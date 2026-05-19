// @matrixcore/mobile-sdk — Task #2871.
//
// Native-SDK skjelett. Re-eksporterer alle public moduler.

export { createMobileClient, type MobileClient, type MobileClientOptions } from "./client";
export { registerDevice, unregisterDevice, type RegisterDeviceInput } from "./device";
export { fetchRemoteConfig, type RemoteConfigResponse } from "./remote-config";
export { checkAppVersion, type AppVersionResponse, type AppVersionAction } from "./app-version";
export { parseDeepLink, buildDeepLink, type DeepLinkMatch, type DeepLinkScreen } from "./deep-links";
export { track, identify, type TrackEvent } from "./tracking";
export { addToCart, getCart, startCheckout, type CartLine, type CheckoutDraft } from "./commerce";
export { startOAuthLogin, exchangeAuthCode, refreshAccessToken, logout, type OAuthTokens } from "./auth";
