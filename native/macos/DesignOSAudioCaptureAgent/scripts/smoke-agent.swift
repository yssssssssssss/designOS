#!/usr/bin/env swift

import Foundation

struct Options {
    var agentPath: String
    var sources: [String]
    var seconds: TimeInterval
}

func parseOptions() throws -> Options {
    var agentPath = ".build/debug/DesignOSAudioCaptureAgent"
    var sources: [String] = []
    var seconds: TimeInterval = 8

    var index = 1
    while index < CommandLine.arguments.count {
        let arg = CommandLine.arguments[index]
        if arg == "--agent", index + 1 < CommandLine.arguments.count {
            agentPath = CommandLine.arguments[index + 1]
            index += 2
            continue
        }
        if arg == "--seconds", index + 1 < CommandLine.arguments.count {
            seconds = TimeInterval(CommandLine.arguments[index + 1]) ?? seconds
            index += 2
            continue
        }
        if arg.hasPrefix("--") {
            index += 1
            continue
        }
        sources.append(arg)
        index += 1
    }

    if sources.isEmpty {
        sources = ["microphone", "system"]
    }
    return Options(agentPath: agentPath, sources: sources, seconds: seconds)
}

func uint32BE(_ data: Data) -> UInt32 {
    data.reduce(UInt32(0)) { ($0 << 8) | UInt32($1) }
}

func sourceName(_ id: UInt8) -> String {
    switch id {
    case 1: return "microphone"
    case 2: return "system"
    default: return "unknown"
    }
}

let options = try parseOptions()
let process = Process()
process.executableURL = URL(fileURLWithPath: options.agentPath)
process.arguments = options.sources

let stdout = Pipe()
let stderrPipe = Pipe()
process.standardOutput = stdout
process.standardError = stderrPipe

let lock = NSLock()
var pending = Data()
var counts: [String: Int] = [:]
var stderrText = ""

stdout.fileHandleForReading.readabilityHandler = { handle in
    let chunk = handle.availableData
    if chunk.isEmpty {
        return
    }

    lock.lock()
    defer { lock.unlock() }
    pending.append(chunk)

    while pending.count >= 4 {
        let bodyLength = Int(uint32BE(pending.prefix(4)))
        let frameLength = 4 + bodyLength
        if pending.count < frameLength {
            return
        }

        let body = pending.dropFirst(4).prefix(bodyLength)
        pending.removeFirst(frameLength)
        if body.count < 9 {
            continue
        }
        counts[sourceName(body[body.startIndex]), default: 0] += 1
    }
}

stderrPipe.fileHandleForReading.readabilityHandler = { handle in
    let text = String(data: handle.availableData, encoding: .utf8) ?? ""
    lock.lock()
    defer { lock.unlock() }
    stderrText += text
}

try process.run()
let deadline = Date().addingTimeInterval(options.seconds)

while Date() < deadline {
    lock.lock()
    let hasAllSources = options.sources.allSatisfy { counts[$0, default: 0] > 0 }
    lock.unlock()
    if hasAllSources {
        break
    }
    Thread.sleep(forTimeInterval: 0.05)
}

stdout.fileHandleForReading.readabilityHandler = nil
stderrPipe.fileHandleForReading.readabilityHandler = nil
process.terminate()
process.waitUntilExit()

lock.lock()
let finalCounts = counts
let finalStderrText = stderrText
lock.unlock()

print("frame_counts=\(finalCounts)")
if !finalStderrText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
    print("agent_stderr=\(finalStderrText.trimmingCharacters(in: .whitespacesAndNewlines))")
}

let missing = options.sources.filter { finalCounts[$0, default: 0] == 0 }
if !missing.isEmpty {
    fputs("missing_sources=\(missing.joined(separator: ","))\n", stderr)
    exit(2)
}
