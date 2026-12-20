Pod::Spec.new do |s|
  s.name           = 'GentleKeys'
  s.version        = '0.1.0'
  s.summary        = 'Hardware-keyboard chords (UIKeyCommand) sent to JS as key events.'
  s.description    = 'Gentle Shell’s desktop shortcuts on an iPad keyboard: UIKeyCommands on the root view controller, listed in the ⌘-hold overlay, sent to src/shell/keys.ts.'
  s.license        = 'MIT'
  s.author         = 'gentle-shell-mobile'
  s.homepage       = 'https://github.com/gentle-shell-mobile/gentle-shell-mobile'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/gentle-shell-mobile/gentle-shell-mobile.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
