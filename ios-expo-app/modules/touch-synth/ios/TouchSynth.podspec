require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name             = 'TouchSynth'
  s.version          = package['version']
  s.summary          = package['description']
  s.description      = package['description']
  s.license          = 'MIT'
  s.author           = 'Sai'
  s.homepage         = 'https://github.com/Gladimore/TouchSynth'
  s.platforms        = { :ios => '15.1' }
  s.swift_version    = '5.9'
  s.source           = { git: '' }
  s.static_framework = true
  s.requires_arc     = true

  s.dependency 'ExpoModulesCore'
  s.frameworks       = 'UIKit', 'Foundation', 'CoreGraphics'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = "**/*.{h,m,mm,c,swift}"
  s.public_header_files = "TouchSynth.h", "TouchSynthBridge.h"
  s.private_header_files = "TSPrivateUIKit.h", "TSTouchLogic.h"
end
