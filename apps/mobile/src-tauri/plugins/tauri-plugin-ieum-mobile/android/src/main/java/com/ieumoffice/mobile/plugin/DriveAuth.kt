package com.ieumoffice.mobile.plugin

import android.accounts.Account
import android.app.Activity
import android.app.PendingIntent
import android.content.Intent
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationRequest.Prompt
import com.google.android.gms.auth.api.identity.AuthorizationRequest.ResourceParameter
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailabilityLight
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Scope

/**
 * Google Drive consent and Google's file picker through Google Play services. Play services keeps
 * the grant: the app only ever sees an access token that lasts an hour. Google knows the app by
 * its package name and signing certificate, so no client id or secret is in the app.
 *
 * The one scope is `drive.file` (decision 0085); the picker allows no other.
 */
internal object DriveAuth {
    private const val DRIVE_FILE = "https://www.googleapis.com/auth/drive.file"
    private const val PICKED = "picked_file_ids"
    private const val GOOGLE_ACCOUNT = "com.google"

    class Grant(val accessToken: String, val scopes: List<String>, val picked: String?)

    fun supported(activity: Activity): Boolean =
        GoogleApiAvailabilityLight.getInstance()
            .isGooglePlayServicesAvailable(activity) == ConnectionResult.SUCCESS

    /** Calls back once: a grant, a screen to show for it, or an error code. */
    fun request(
        activity: Activity,
        account: String?,
        pick: Boolean,
        interactive: Boolean,
        onGrant: (Grant) -> Unit,
        onScreen: (PendingIntent) -> Unit,
        onError: (String) -> Unit,
    ) {
        val builder = AuthorizationRequest.builder()
            .setRequestedScopes(listOf(Scope(DRIVE_FILE)))
        if (account != null) builder.setAccount(Account(account, GOOGLE_ACCOUNT))
        if (pick) {
            builder
                .setOptOutIncludingGrantedScopes(true)
                .setPrompt(
                    if (account == null) Prompt.CONSENT or Prompt.SELECT_ACCOUNT else Prompt.CONSENT
                )
                .addResourceParameter(ResourceParameter.PICKER_OAUTH_TRIGGER, "true")
                .addResourceParameter(ResourceParameter.PICKER_ALLOW_MULTIPLE, "true")
        } else if (interactive && account == null) {
            builder.setPrompt(Prompt.SELECT_ACCOUNT)
        }
        Identity.getAuthorizationClient(activity)
            .authorize(builder.build())
            .addOnSuccessListener { result ->
                val screen = if (result.hasResolution()) result.pendingIntent else null
                when {
                    screen == null -> settle(result, onGrant, onError)
                    interactive -> onScreen(screen)
                    else -> onError("NEEDS_CONSENT")
                }
            }
            .addOnFailureListener { onError(codeOf(it)) }
    }

    /** What the screen came back with. */
    fun result(activity: Activity, data: Intent?, onGrant: (Grant) -> Unit, onError: (String) -> Unit) {
        val result = try {
            Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data)
        } catch (err: ApiException) {
            onError(codeOf(err))
            return
        }
        settle(result, onGrant, onError)
    }

    fun clearToken(activity: Activity, token: String, done: () -> Unit) {
        Identity.getAuthorizationClient(activity)
            .clearToken(ClearTokenRequest.builder().setToken(token).build())
            .addOnCompleteListener { done() }
    }

    private fun settle(result: AuthorizationResult, onGrant: (Grant) -> Unit, onError: (String) -> Unit) {
        val token = result.accessToken
        if (token.isNullOrEmpty()) {
            onError("FAILED")
            return
        }
        onGrant(
            Grant(token, result.grantedScopes.orEmpty(), result.tokenResponseParams?.getString(PICKED))
        )
    }

    /** Only the kind of error leaves: Google's text could name the account. */
    private fun codeOf(err: Exception): String = when ((err as? ApiException)?.statusCode) {
        CommonStatusCodes.CANCELED -> "USER_CANCELLED"
        CommonStatusCodes.NETWORK_ERROR, CommonStatusCodes.TIMEOUT -> "NETWORK"
        CommonStatusCodes.SIGN_IN_REQUIRED, CommonStatusCodes.RESOLUTION_REQUIRED,
        CommonStatusCodes.INVALID_ACCOUNT -> "NEEDS_CONSENT"
        else -> "FAILED"
    }
}
