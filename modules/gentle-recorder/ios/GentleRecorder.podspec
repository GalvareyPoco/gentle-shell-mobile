Pod::Spec.new do |s|
  s.name           = 'GentleRecorder'
  s.version        = '0.1.0'
  s.summary        = 'Records dictation to a 16 kHz WAV and keeps the voice models.'
  s.description    = 'Microphone capture for on-device dictation (AVAudioEngine to 16 kHz mono PCM), the phone’s hardware facts and the voice models folder, for src/voice.'
  s.license        = 'MIT'
  s.author         = 'gentle-shell-mobile'
  s.homepage       = 'https://github.com/gentle-shell-mobile/gentle-shell-mobile'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/gentle-shell-mobile/gentle-shell-mobile.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
