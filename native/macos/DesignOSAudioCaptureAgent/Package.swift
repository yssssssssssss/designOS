// swift-tools-version: 5.10

import PackageDescription

let package = Package(
    name: "DesignOSAudioCaptureAgent",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .library(name: "DesignOSAudioCaptureAgentCore", targets: ["DesignOSAudioCaptureAgentCore"]),
        .executable(name: "DesignOSAudioCaptureAgent", targets: ["DesignOSAudioCaptureAgent"])
    ],
    targets: [
        .target(
            name: "DesignOSAudioCaptureAgentCore",
            linkerSettings: [
                .linkedFramework("AVFoundation"),
                .linkedFramework("CoreAudio")
            ]
        ),
        .executableTarget(
            name: "DesignOSAudioCaptureAgent",
            dependencies: ["DesignOSAudioCaptureAgentCore"]
        ),
        .testTarget(
            name: "DesignOSAudioCaptureAgentCoreTests",
            dependencies: ["DesignOSAudioCaptureAgentCore"]
        )
    ]
)
