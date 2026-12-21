// The Intl polyfills must run before any route module or message formats.
import "./i18n/polyfills";
// Before the app, so errors while it loads are reported too.
import "./diagnostics/crash-reports";
import "expo-router/entry";
