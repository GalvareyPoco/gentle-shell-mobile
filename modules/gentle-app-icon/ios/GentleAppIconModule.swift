// iOS shows its own alert after every icon change, so src/theme/appIcon.ts only switches after an
// explicit choice.

import ExpoModulesCore
import UIKit

public class GentleAppIconModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GentleAppIcon")

    // The alternate icon shown now, or nil for the primary one.
    AsyncFunction("current") { (ids: [String]) -> String? in
      _ = ids
      return UIApplication.shared.alternateIconName
    }.runOnQueue(.main)

    AsyncFunction("setIcon") { (name: String?, ids: [String], promise: Promise) in
      _ = ids
      let app = UIApplication.shared
      guard app.supportsAlternateIcons else {
        promise.reject("ERR_ICON_UNSUPPORTED", "This device does not change app icons.")
        return
      }
      if app.alternateIconName == name {
        promise.resolve(nil)
        return
      }
      app.setAlternateIconName(name) { error in
        if let error = error {
          promise.reject("ERR_ICON_REFUSED", error.localizedDescription)
        } else {
          promise.resolve(nil)
        }
      }
    }.runOnQueue(.main)
  }
}
