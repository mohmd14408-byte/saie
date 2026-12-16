import ExpoModulesCore
import UIKit

public class TouchSynthModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TouchSynth")

    Function("isAvailable") { () -> Bool in
      return true
    }

    Function("getRuntimeDiagnostics") { () -> [String: Bool] in
      let raw = SaiTouchSynthBridge.runtimeDiagnostics()
      var result: [String: Bool] = [:]
      for (key, value) in raw {
        result[key] = value.boolValue
      }
      return result
    }

    AsyncFunction("tap") { (x: Double, y: Double, durationMs: Double?, deliveryOptions: Int?, promise: Promise) in
      let dur = max(0.01, (durationMs ?? 55.0) / 1000.0)
      let opts = UInt(max(0, deliveryOptions ?? 0))
      SaiTouchSynthBridge.performTap(
        x: x,
        y: y,
        duration: dur,
        verboseLogging: true,
        deliveryOptions: opts
      ) { finished in
        promise.resolve(finished)
      }
    }
  }
}
