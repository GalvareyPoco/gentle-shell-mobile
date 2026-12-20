Pod::Spec.new do |s|
  s.name           = 'GentleLiveActivity'
  s.version        = '0.1.0'
  s.summary        = 'Starts, updates and ends Gentle Shell’s session Live Activities (local ActivityKit).'
  s.description    = 'Gentle Shell’s Live Activity: ActivityKit over GentleLiveActivityAttributes, drawn by the widget extension plugins/withLiveActivity.js adds. Local only, no push.'
  s.license        = 'MIT'
  s.author         = 'gentle-shell-mobile'
  s.homepage       = 'https://github.com/gentle-shell-mobile/gentle-shell-mobile'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/gentle-shell-mobile/gentle-shell-mobile.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
  s.frameworks = 'ActivityKit'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
