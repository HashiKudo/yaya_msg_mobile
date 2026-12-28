Pod::Spec.new do |s|
  s.name         = "YayaSherpaOnnx"
  s.version      = "2.0.3"
  s.summary      = "Vendored SherpaOnnxC.xcframework for offline iOS speech recognition"
  s.homepage     = "https://github.com/k2-fsa/sherpa-onnx"
  s.license      = { :type => "Apache-2.0" }
  s.author       = "yaya_msg_mobile"
  s.platforms    = { :ios => "15.1" }
  s.source       = { :path => "." }

  xcframework_path = File.join(__dir__, "SherpaOnnxC.xcframework")
  if File.exist?(File.join(xcframework_path, "Info.plist"))
    s.vendored_frameworks = "SherpaOnnxC.xcframework"
    s.frameworks = ["AudioToolbox", "Accelerate"]
    s.libraries = ["c++"]
  else
    Pod::UI.warn "[YayaSherpaOnnx] SherpaOnnxC.xcframework not found. Run `bash scripts/download-ios-sherpa.sh` before `pod install` to enable offline ASR."
  end
end
