//! Who may use Drive, and with which access token (the phone's side of decisions 0033 and 0085).
//!
//! - Android: Google Play services keeps the grant and hands out access tokens. The app stores no
//!   token at all.
//! - iOS: the app signs in as its own iOS client (PKCE, no secret) in the system sign-in sheet and
//!   seals the refresh token in its own vault.
//!
//! The one scope is `drive.file`. Tokens never reach the WebView, a log or an error text.

use crate::ai::generate_pkce_pair;
use crate::drive::formats::picked_file_ids;
use crate::error::MobileResult;
use crate::secrets::SealedVault;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tauri_plugin_ieum_mobile::auth::{DriveAuthError, DriveAuthRequest, NativeAuthBridge};
use url::Url;

pub const DRIVE_SCOPE: &str = "https://www.googleapis.com/auth/drive.file";
const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const CLIENT_ID_SUFFIX: &str = ".apps.googleusercontent.com";
const VAULT_SLOT: &str = "google-drive";
/// Play services does not say when a token ends. It is asked again well within the hour.
const PLAY_TOKEN_LIFE: Duration = Duration::from_secs(40 * 60);

/// How this build and device reach Google.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DriveClient {
    /// Google Play services; Google knows the app by its package name and signing certificate.
    Play,
    /// The app's own iOS OAuth client.
    Browser { client_id: String },
}

/// The client this build was made with. Without it nothing about Drive is shown.
pub fn compiled_drive_client() -> Option<DriveClient> {
    if cfg!(target_os = "android") {
        (option_env!("IEUM_MOBILE_GOOGLE_DRIVE_ANDROID") == Some("1")).then_some(DriveClient::Play)
    } else if cfg!(target_os = "ios") {
        option_env!("IEUM_MOBILE_GOOGLE_IOS_CLIENT_ID")
            .map(str::trim)
            .filter(|id| reversed_client_id(id).is_some())
            .map(|id| DriveClient::Browser { client_id: id.to_string() })
    } else {
        None
    }
}

/// The address scheme Google gives an iOS client: its client id, reversed.
fn reversed_client_id(client_id: &str) -> Option<String> {
    let name = client_id.strip_suffix(CLIENT_ID_SUFFIX)?;
    let plain = |b: u8| b.is_ascii_alphanumeric() || b == b'-';
    (!name.is_empty() && name.bytes().all(plain)).then(|| format!("com.googleusercontent.apps.{name}"))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ConnectFailure {
    Cancelled,
    /// Google refused, or the person did.
    Denied,
    /// Drive access was left unticked on Google's page.
    Scope,
    Network,
    /// This device has no Google Play services.
    Unsupported,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenError {
    /// Google no longer honours the grant: the connection is over.
    Ended,
    Network,
}

struct Access {
    token: String,
    until: Instant,
}

#[derive(Serialize, Deserialize)]
struct Sealed {
    refresh_token: String,
}

#[derive(Deserialize)]
struct TokenAnswer {
    #[serde(default)]
    access_token: String,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    expires_in: u64,
    #[serde(default)]
    scope: Option<String>,
}

pub struct DriveAuth {
    client: DriveClient,
    bridge: Arc<dyn NativeAuthBridge>,
    vault: SealedVault,
    http: reqwest::Client,
    token_url: String,
    access: Mutex<Option<Access>>,
    /// Concurrent callers share one refresh.
    refreshing: tokio::sync::Mutex<()>,
    /// The latest sign-in or pick; an older one that ends later changes nothing.
    attempt: AtomicU64,
}

impl DriveAuth {
    pub fn new(
        client: DriveClient,
        bridge: Arc<dyn NativeAuthBridge>,
        vault: SealedVault,
        http: reqwest::Client,
    ) -> Self {
        Self {
            client,
            bridge,
            vault,
            http,
            token_url: TOKEN_URL.to_string(),
            access: Mutex::new(None),
            refreshing: tokio::sync::Mutex::new(()),
            attempt: AtomicU64::new(0),
        }
    }

    #[cfg(test)]
    pub fn with_token_url(mut self, url: String) -> Self {
        self.token_url = url;
        self
    }

    fn cached(&self) -> Option<String> {
        let guard = self.access.lock().unwrap_or_else(|e| e.into_inner());
        guard.as_ref().filter(|a| Instant::now() < a.until).map(|a| a.token.clone())
    }

    fn keep(&self, token: String, life: Duration) {
        *self.access.lock().unwrap_or_else(|e| e.into_inner()) =
            Some(Access { token, until: Instant::now() + life });
    }

    fn drop_access(&self) {
        *self.access.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }

    async fn play(&self, request: DriveAuthRequest) -> Result<(String, Vec<String>, Option<String>), DriveAuthError> {
        let bridge = self.bridge.clone();
        let grant = tauri::async_runtime::spawn_blocking(move || bridge.drive_authorize(&request))
            .await
            .map_err(|_| DriveAuthError::Failed)??;
        Ok((grant.access_token, grant.scopes, grant.picked_file_ids))
    }

    /// A usable access token, asked for again when the last one ran out.
    pub async fn token(&self, account: Option<&str>) -> Result<String, TokenError> {
        if let Some(token) = self.cached() {
            return Ok(token);
        }
        let _one = self.refreshing.lock().await;
        if let Some(token) = self.cached() {
            return Ok(token);
        }
        let attempt = self.attempt.load(Ordering::SeqCst);
        let (token, life) = match &self.client {
            DriveClient::Play => {
                let request = DriveAuthRequest {
                    account: account.map(str::to_string),
                    pick: false,
                    interactive: false,
                };
                let (token, _, _) = self.play(request).await.map_err(|e| match e {
                    DriveAuthError::NeedsConsent => TokenError::Ended,
                    _ => TokenError::Network,
                })?;
                (token, PLAY_TOKEN_LIFE)
            }
            DriveClient::Browser { client_id } => self.refresh(client_id).await?,
        };
        // a sign-in that ended meanwhile has put its own token here
        if self.attempt.load(Ordering::SeqCst) == attempt {
            self.keep(token.clone(), life);
        }
        Ok(token)
    }

    /// Google answered 401 to `token`: the next call asks for another.
    pub async fn rejected(&self, token: &str) {
        self.drop_access();
        if self.client == DriveClient::Play {
            let (bridge, token) = (self.bridge.clone(), token.to_string());
            let _ = tauri::async_runtime::spawn_blocking(move || bridge.drive_clear_token(&token)).await;
        }
    }

    async fn refresh(&self, client_id: &str) -> Result<(String, Duration), TokenError> {
        let sealed: Option<Sealed> = self.vault.read_sealed(VAULT_SLOT).map_err(|_| TokenError::Network)?;
        // a vault that could not be opened any more was wiped: there is nothing left to refresh
        let sealed = sealed.ok_or(TokenError::Ended)?;
        let response = self
            .http
            .post(&self.token_url)
            .form(&[
                ("client_id", client_id),
                ("refresh_token", &sealed.refresh_token),
                ("grant_type", "refresh_token"),
            ])
            .send()
            .await
            .map_err(|_| TokenError::Network)?;
        let status = response.status().as_u16();
        if status == 400 || status == 401 {
            let body: serde_json::Value = response.json().await.unwrap_or_default();
            // the one answer that means the grant itself is gone
            return Err(if body["error"] == "invalid_grant" { TokenError::Ended } else { TokenError::Network });
        }
        if status != 200 {
            return Err(TokenError::Network);
        }
        let answer: TokenAnswer = response.json().await.map_err(|_| TokenError::Network)?;
        if answer.access_token.is_empty() {
            return Err(TokenError::Network);
        }
        Ok((answer.access_token, life_of(answer.expires_in)))
    }

    /// Google's consent, with its file picker when `pick`. Answers with the picked ids.
    pub async fn sign_in(&self, pick: bool, account: Option<&str>) -> Result<Vec<String>, ConnectFailure> {
        let attempt = self.attempt.fetch_add(1, Ordering::SeqCst) + 1;
        let current = || self.attempt.load(Ordering::SeqCst) == attempt;
        match &self.client {
            DriveClient::Play => {
                let request = DriveAuthRequest {
                    account: account.map(str::to_string),
                    pick,
                    interactive: true,
                };
                let (token, scopes, picked) = self.play(request).await.map_err(failure_of)?;
                if !current() {
                    return Err(ConnectFailure::Cancelled);
                }
                if !scopes.iter().any(|s| s == DRIVE_SCOPE) {
                    return Err(ConnectFailure::Scope);
                }
                self.keep(token, PLAY_TOKEN_LIFE);
                Ok(picked_file_ids(picked.as_deref()))
            }
            DriveClient::Browser { client_id } => {
                let scheme = reversed_client_id(client_id).ok_or(ConnectFailure::Unsupported)?;
                let redirect = format!("{scheme}:/oauth2redirect");
                let (verifier, challenge) = generate_pkce_pair();
                let (state, _) = generate_pkce_pair();
                let address = consent_url(client_id, &redirect, &challenge, &state, pick, account);
                let bridge = self.bridge.clone();
                let back = tauri::async_runtime::spawn_blocking(move || {
                    bridge.browse_for_callback(&address, &scheme)
                })
                .await
                .map_err(|_| ConnectFailure::Denied)?
                .map_err(failure_of)?;
                let (code, picked) = code_of(&back, &redirect, &state, pick)?;
                let answer = self.exchange(client_id, &redirect, &code, &verifier).await?;
                if !current() {
                    return Err(ConnectFailure::Cancelled);
                }
                let refresh_token = answer.refresh_token.filter(|t| !t.is_empty()).ok_or(ConnectFailure::Network)?;
                self.vault
                    .write_sealed(VAULT_SLOT, &Sealed { refresh_token })
                    .map_err(|_| ConnectFailure::Denied)?;
                self.keep(answer.access_token, life_of(answer.expires_in));
                Ok(picked)
            }
        }
    }

    async fn exchange(
        &self,
        client_id: &str,
        redirect: &str,
        code: &str,
        verifier: &str,
    ) -> Result<TokenAnswer, ConnectFailure> {
        let response = self
            .http
            .post(&self.token_url)
            .form(&[
                ("client_id", client_id),
                ("code", code),
                ("code_verifier", verifier),
                ("redirect_uri", redirect),
                ("grant_type", "authorization_code"),
            ])
            .send()
            .await
            .map_err(|_| ConnectFailure::Network)?;
        match response.status().as_u16() {
            200 => {}
            400 | 401 => return Err(ConnectFailure::Denied),
            _ => return Err(ConnectFailure::Network),
        }
        let answer: TokenAnswer = response.json().await.map_err(|_| ConnectFailure::Network)?;
        if answer.scope.as_deref().is_some_and(|s| !grants_drive(s)) {
            return Err(ConnectFailure::Scope);
        }
        if answer.access_token.is_empty() {
            return Err(ConnectFailure::Network);
        }
        Ok(answer)
    }

    /// Forgets the connection on this phone. Google's grant is not revoked: it is one grant for
    /// the whole app, and revoking it would also end the connection on the person's PC and the
    /// access to every file picked before.
    pub async fn forget(&self) -> MobileResult<()> {
        self.attempt.fetch_add(1, Ordering::SeqCst);
        let token = self.access.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Some(access) = token {
            self.rejected(&access.token).await;
        }
        self.vault.delete_sealed(VAULT_SLOT)
    }
}

fn failure_of(err: DriveAuthError) -> ConnectFailure {
    match err {
        DriveAuthError::Unsupported => ConnectFailure::Unsupported,
        DriveAuthError::Cancelled => ConnectFailure::Cancelled,
        DriveAuthError::Network => ConnectFailure::Network,
        DriveAuthError::NeedsConsent | DriveAuthError::Failed => ConnectFailure::Denied,
    }
}

/// A minute less than Google says, so that no token is used in its last moments.
fn life_of(expires_in: u64) -> Duration {
    Duration::from_secs(expires_in.saturating_sub(60))
}

fn grants_drive(scopes: &str) -> bool {
    scopes.split(' ').any(|s| s == DRIVE_SCOPE)
}

fn consent_url(
    client_id: &str,
    redirect: &str,
    challenge: &str,
    state: &str,
    pick: bool,
    account: Option<&str>,
) -> String {
    let mut url = Url::parse(AUTH_URL).expect("a fixed address");
    {
        let mut query = url.query_pairs_mut();
        query
            .append_pair("client_id", client_id)
            .append_pair("redirect_uri", redirect)
            .append_pair("response_type", "code")
            .append_pair("scope", DRIVE_SCOPE)
            .append_pair("code_challenge", challenge)
            .append_pair("code_challenge_method", "S256")
            .append_pair("state", state)
            .append_pair("access_type", "offline")
            .append_pair("prompt", "consent");
        if pick {
            query.append_pair("trigger_onepick", "true").append_pair("allow_multiple", "true");
        }
        if let Some(account) = account {
            query.append_pair("login_hint", account);
        }
    }
    url.into()
}

/// The code (and picked ids) in the address the sign-in sheet came back to.
fn code_of(back: &str, redirect: &str, state: &str, pick: bool) -> Result<(String, Vec<String>), ConnectFailure> {
    if back.split(['?', '#']).next() != Some(redirect) {
        return Err(ConnectFailure::Denied);
    }
    let url = Url::parse(back).map_err(|_| ConnectFailure::Denied)?;
    let value = |name: &str| url.query_pairs().find(|(k, _)| k == name).map(|(_, v)| v.into_owned());
    if value("state").as_deref() != Some(state) {
        return Err(ConnectFailure::Denied);
    }
    if value("scope").is_some_and(|s| !grants_drive(&s)) {
        return Err(ConnectFailure::Scope);
    }
    match value("code").filter(|c| !c.is_empty()) {
        Some(code) => Ok((code, picked_file_ids(value("picked_file_ids").as_deref()))),
        // closing the picker comes back as a refusal
        None if pick => Err(ConnectFailure::Cancelled),
        None => Err(ConnectFailure::Denied),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "123-abc.apps.googleusercontent.com";

    #[test]
    fn the_scheme_is_the_client_id_reversed() {
        assert_eq!(reversed_client_id(ID).as_deref(), Some("com.googleusercontent.apps.123-abc"));
        assert_eq!(reversed_client_id("123-abc"), None);
        assert_eq!(reversed_client_id("a/b.apps.googleusercontent.com"), None);
    }

    #[test]
    fn the_consent_page_asks_for_one_scope_and_shows_the_picker_only_for_a_pick() {
        let plain = consent_url(ID, "x:/r", "c", "s", false, None);
        assert!(plain.starts_with("https://accounts.google.com/o/oauth2/v2/auth?"));
        assert!(plain.contains("scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fdrive.file&"));
        assert!(plain.contains("code_challenge_method=S256") && !plain.contains("onepick"));
        assert!(!plain.contains("client_secret"));
        let pick = consent_url(ID, "x:/r", "c", "s", true, Some("a@b.kr"));
        assert!(pick.contains("trigger_onepick=true&allow_multiple=true&login_hint=a%40b.kr"));
    }

    #[test]
    fn only_the_answer_to_this_sign_in_counts() {
        let r = "com.x:/oauth2redirect";
        let ok = code_of("com.x:/oauth2redirect?state=s&code=k&picked_file_ids=a,b", r, "s", true);
        assert_eq!(ok, Ok(("k".into(), vec!["a".into(), "b".into()])));
        let of = |back: &str, pick| code_of(back, r, "s", pick).unwrap_err();
        assert_eq!(of("com.x:/oauth2redirect?state=other&code=k", false), ConnectFailure::Denied);
        assert_eq!(of("com.y:/oauth2redirect?state=s&code=k", false), ConnectFailure::Denied);
        assert_eq!(of("com.x:/oauth2redirect?state=s&error=access_denied", true), ConnectFailure::Cancelled);
        assert_eq!(of("com.x:/oauth2redirect?state=s&error=access_denied", false), ConnectFailure::Denied);
        assert_eq!(of("com.x:/oauth2redirect?state=s&code=k&scope=email", false), ConnectFailure::Scope);
    }
}
