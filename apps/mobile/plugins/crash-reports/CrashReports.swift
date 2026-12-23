// Added to AppDelegate.swift by plugins/with-crash-reports.js.
import RNSentry
import Sentry

enum CrashReports {
  // Keep these lists and the ones in CrashReports.kt and src/diagnostics/redact.ts alike.
  private static let contextFields: [String: Set<String>] = [
    "app": ["app_identifier", "app_version", "app_build", "in_foreground"],
    "device": ["arch", "family", "model", "model_id", "simulator", "memory_size", "free_memory"],
    "os": ["name", "version", "build"],
  ]
  private static let tags: Set<String> = ["runtime_version", "event.origin", "event.environment"]

  static func start() {
    #if !DEBUG
    let info = Bundle.main.infoDictionary ?? [:]
    guard let dsn = info["PadelasoSentryDsn"] as? String else { return }
    // Not RNSentrySDK.start: without a sentry.options.json it hands over no options and crashes.
    let options = Options()
    RNSentryStart.update(withReactDefaults: options)
    options.dsn = dsn
    options.environment = info["PadelasoEnvironment"] as? String ?? "unknown"
    options.sendDefaultPii = false
    options.maxBreadcrumbs = 0
    options.enableAutoBreadcrumbTracking = false
    options.enableNetworkBreadcrumbs = false
    options.enableNetworkTracking = false
    options.enableAutoPerformanceTracing = false
    options.enableAutoSessionTracking = false
    options.beforeSend = redact
    options.initialScope = { scope in
      if let version = info["PadelasoRuntimeVersion"] as? String {
        scope.setTag(value: version, key: "runtime_version")
      }
      return scope
    }
    RNSentryStart.update(withReactFinals: options)
    RNSentryStart.start(options: options)
    #endif
  }

  /// Keeps the crash type, the stack traces and the build and device details. Everything that can hold
  /// text from the app goes: an exception's message can quote a name, a link or a match, and a
  /// processor register can hold a short text.
  private static func redact(_ event: Event) -> Event? {
    event.message = nil
    // Sentry looks up the city from the connection's IP unless the event brings its own location.
    let user = User()
    user.geo = Geo()
    event.user = user
    event.request = nil
    event.extra = nil
    event.breadcrumbs = nil
    event.serverName = nil
    event.transaction = nil
    event.tags = event.tags?.filter { tags.contains($0.key) }
    event.context = event.context?.reduce(into: [:]) { kept, entry in
      guard let fields = contextFields[entry.key] else { return }
      kept[entry.key] = entry.value.filter { fields.contains($0.key) }
    }
    for exception in event.exceptions ?? [] {
      // React Native puts the error's message in the exception's name.
      if exception.type?.range(of: "^\\w*(Error|Exception)$|^(EXC_|SIG)\\w+$", options: .regularExpression) == nil {
        exception.type = "Exception"
      }
      exception.value = nil
      exception.mechanism?.desc = nil
      exception.mechanism?.data = nil
      exception.stacktrace?.registers = [:]
    }
    for thread in event.threads ?? [] {
      thread.name = nil
      thread.stacktrace?.registers = [:]
    }
    return event
  }
}
