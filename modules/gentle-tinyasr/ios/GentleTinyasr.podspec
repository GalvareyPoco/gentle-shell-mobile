Pod::Spec.new do |s|
  s.name           = 'GentleTinyasr'
  s.version        = '0.1.0'
  s.summary        = 'Transcribes dictation on the device with TinyASR.'
  s.description    = 'The TinyASR engine (rust/tinyasr) for 16 kHz mono recordings, with its Silero voice detector, and the unpacking of its model, for src/voice.'
  s.license        = 'MIT'
  s.author         = 'gentle-shell-mobile'
  s.homepage       = 'https://github.com/gentle-shell-mobile/gentle-shell-mobile'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/gentle-shell-mobile/gentle-shell-mobile.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.libraries = 'z'

  s.source_files = '*.{swift,h}'
  s.public_header_files = 'gentle_tinyasr.h'
  s.vendored_frameworks = 'GentleTinyasrFramework.xcframework'
  s.resource_bundles = { 'GentleTinyasrAssets' => ['assets/*'] }
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
