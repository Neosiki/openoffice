use std::collections::VecDeque;
use std::sync::Mutex;

/// What the app asks Google Play services for (Android). The scope is always `drive.file`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DriveAuthRequest {
    /// The account to use; `None` lets the person choose one.
    pub account: Option<String>,
    /// Shows Google's file picker with the consent.
    pub pick: bool,
    /// `false` answers `NeedsConsent` instead of showing anything.
    pub interactive: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DriveAuthGrant {
    pub access_token: String,
    pub scopes: Vec<String>,
    /// Google's `picked_file_ids`, as it came.
    pub picked_file_ids: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DriveAuthError {
    /// No Google Play services here.
    Unsupported,
    /// Google wants to ask the person, and the request was not interactive.
    NeedsConsent,
    Cancelled,
    Network,
    Failed,
}

/// Native keystore and system auth browser bridge (Android Keystore/CustomTabs, iOS Keychain/ASWebAuthenticationSession).
pub trait NativeAuthBridge: Send + Sync {
    /// Returns a persistent 32-byte device-bound master key stored in Android Keystore or iOS Keychain.
    fn get_or_create_master_key(&self) -> Result<[u8; 32], String>;
    /// Launches Chrome Custom Tabs (Android) or ASWebAuthenticationSession (iOS) for OAuth sign-in.
    fn launch_auth_browser(&self, auth_url: &str, callback_scheme: &str) -> Result<(), String>;

    /// Whether `drive_authorize` can work on this device. Shows nothing.
    fn drive_auth_supported(&self) -> bool {
        false
    }
    /// Android: a Drive access token from Google Play services, which keeps the grant itself.
    /// Blocks until the person has answered.
    fn drive_authorize(&self, _request: &DriveAuthRequest) -> Result<DriveAuthGrant, DriveAuthError> {
        Err(DriveAuthError::Unsupported)
    }
    /// Android: drops an access token Google no longer takes from the local cache.
    fn drive_clear_token(&self, _access_token: &str) {}
    /// iOS: opens the system sign-in sheet and answers with the address it came back to.
    fn browse_for_callback(
        &self,
        _auth_url: &str,
        _callback_scheme: &str,
    ) -> Result<String, DriveAuthError> {
        Err(DriveAuthError::Unsupported)
    }
}

/// Host/test implementation keeping an ephemeral random 32-byte key in memory only.
pub struct HostAuthBridge {
    key: Mutex<[u8; 32]>,
    launched_urls: Mutex<Vec<String>>,
    drive_answers: Mutex<VecDeque<Result<DriveAuthGrant, DriveAuthError>>>,
    drive_requests: Mutex<Vec<DriveAuthRequest>>,
    cleared_tokens: Mutex<Vec<String>>,
}

impl Default for HostAuthBridge {
    fn default() -> Self {
        Self::new([0x42; 32])
    }
}

impl HostAuthBridge {
    pub fn new(master_key: [u8; 32]) -> Self {
        Self {
            key: Mutex::new(master_key),
            launched_urls: Mutex::new(Vec::new()),
            drive_answers: Mutex::new(VecDeque::new()),
            drive_requests: Mutex::new(Vec::new()),
            cleared_tokens: Mutex::new(Vec::new()),
        }
    }

    /// Queues the answer of the next `drive_authorize`; with none left it needs consent.
    pub fn answer_drive(&self, answer: Result<DriveAuthGrant, DriveAuthError>) {
        self.drive_answers.lock().unwrap().push_back(answer);
    }

    pub fn drive_requests(&self) -> Vec<DriveAuthRequest> {
        self.drive_requests.lock().unwrap().clone()
    }

    pub fn cleared_drive_tokens(&self) -> Vec<String> {
        self.cleared_tokens.lock().unwrap().clone()
    }

    pub fn last_launched_url(&self) -> Option<String> {
        self.launched_urls.lock().unwrap().last().cloned()
    }
}

impl NativeAuthBridge for HostAuthBridge {
    fn get_or_create_master_key(&self) -> Result<[u8; 32], String> {
        Ok(*self.key.lock().unwrap())
    }

    fn launch_auth_browser(&self, auth_url: &str, _callback_scheme: &str) -> Result<(), String> {
        self.launched_urls.lock().unwrap().push(auth_url.to_string());
        Ok(())
    }

    fn drive_auth_supported(&self) -> bool {
        true
    }

    fn drive_authorize(&self, request: &DriveAuthRequest) -> Result<DriveAuthGrant, DriveAuthError> {
        self.drive_requests.lock().unwrap().push(request.clone());
        self.drive_answers
            .lock()
            .unwrap()
            .pop_front()
            .unwrap_or(Err(DriveAuthError::NeedsConsent))
    }

    fn drive_clear_token(&self, access_token: &str) {
        self.cleared_tokens.lock().unwrap().push(access_token.to_string());
    }
}
