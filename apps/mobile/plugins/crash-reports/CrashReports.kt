// Written next to MainApplication.kt by plugins/with-crash-reports.js.
import android.app.Application
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import io.sentry.Sentry
import io.sentry.SentryEvent
import io.sentry.protocol.App
import io.sentry.protocol.Device
import io.sentry.protocol.Geo
import io.sentry.protocol.OperatingSystem
import io.sentry.protocol.User
import io.sentry.react.RNSentrySDK

object CrashReports {
  // Keep these lists and the ones in CrashReports.swift and src/diagnostics/redact.ts alike.
  private val tags = setOf("runtime_version", "event.origin", "event.environment")

  fun start(application: Application) {
    if (application.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) return
    val values = application.packageManager
      .getApplicationInfo(application.packageName, PackageManager.GET_META_DATA)
      .metaData ?: return
    val dsn = values.getString("PadelasoSentryDsn") ?: return
    RNSentrySDK.init(application) { options ->
      options.dsn = dsn
      options.environment = values.getString("PadelasoEnvironment") ?: "unknown"
      options.isSendDefaultPii = false
      options.maxBreadcrumbs = 0
      options.enableAllAutoBreadcrumbs(false)
      options.isEnableAutoSessionTracking = false
      options.setBeforeSend { event, _ -> redact(event) }
    }
    values.getString("PadelasoRuntimeVersion")?.let { version ->
      Sentry.configureScope { scope -> scope.setTag("runtime_version", version) }
    }
  }

  /**
   * Keeps the crash type, the stack traces and the build and device details. Everything that can hold
   * text from the app goes: an exception's message can quote a name, a link or a match, and a
   * processor register can hold a short text.
   */
  private fun redact(event: SentryEvent): SentryEvent {
    event.message = null
    // Sentry looks up the city from the connection's IP unless the event brings its own location.
    event.user = User().apply { geo = Geo() }
    event.request = null
    event.setExtras(null)
    event.breadcrumbs = null
    event.serverName = null
    event.transaction = null
    event.tags = event.tags?.filterKeys { it in tags }
    val (app, device, os) = event.contexts.run { Triple(app, device, operatingSystem) }
    event.contexts.keys().toList().forEach { event.contexts.remove(it) }
    app?.let { full ->
      event.contexts.setApp(App().apply {
        appIdentifier = full.appIdentifier
        appVersion = full.appVersion
        appBuild = full.appBuild
        inForeground = full.inForeground
      })
    }
    os?.let { full ->
      event.contexts.setOperatingSystem(OperatingSystem().apply {
        name = full.name
        version = full.version
        build = full.build
      })
    }
    device?.let { full ->
      event.contexts.setDevice(Device().apply {
        archs = full.archs
        brand = full.brand
        family = full.family
        manufacturer = full.manufacturer
        model = full.model
        modelId = full.modelId
        isSimulator = full.isSimulator
        memorySize = full.memorySize
        freeMemory = full.freeMemory
      })
    }
    event.exceptions?.forEach { exception ->
      exception.value = null
      exception.mechanism?.description = null
      exception.mechanism?.data = null
      exception.stacktrace?.registers = null
    }
    event.threads?.forEach { thread ->
      thread.name = null
      thread.stacktrace?.registers = null
    }
    return event
  }
}
