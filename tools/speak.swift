// speak: text → WAV plus the time of every word, with the Mac's own voices (AVSpeechSynthesizer).
// Usage: speak <voice name, e.g. "Ava" or "Ava (Premium)"> <rate 0.3–0.6> <out dir>  < [{ "id": "...", "text": "..." }]
// Prints [{ "id", "file", "duration", "words": [{ "text", "start", "end" }] }] and the voice it used on stderr.
import AVFoundation
import Foundation

struct Line: Codable { let id: String; let text: String }
struct Word: Codable { let text: String; let start: Double; let end: Double }
struct Out: Codable { let id: String; let file: String; let duration: Double; let words: [Word] }

let args = CommandLine.arguments
guard args.count >= 4 else { FileHandle.standardError.write("usage: speak <voice> <rate> <outdir>\n".data(using: .utf8)!); exit(2) }
let wanted = args[1], rate = Float(args[2]) ?? 0.5, outDir = URL(fileURLWithPath: args[3])
try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
let lines = try JSONDecoder().decode([Line].self, from: FileHandle.standardInput.readDataToEndOfFile())

// Best match: exact name, then the base name ("Ava (Premium)" → Ava) at the highest quality installed.
let all = AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("en") }
let base = wanted.replacingOccurrences(of: #"\s*\(.*\)$"#, with: "", options: .regularExpression)
let quality: (AVSpeechSynthesisVoice) -> Int = { $0.quality == .premium ? 3 : $0.quality == .enhanced ? 2 : 1 }
// Not installed: the best-quality English voice there is, preferring natural-sounding ones over novelty voices.
let natural = ["Ava", "Zoe", "Evan", "Nathan", "Noelle", "Joelle", "Samantha", "Allison", "Susan", "Tom", "Daniel", "Serena", "Kate", "Karen", "Moira", "Rishi", "Tessa"]
let rank: (AVSpeechSynthesisVoice) -> Int = { v in
  quality(v) * 100 + (v.language == "en-US" ? 20 : 0) + max(0, natural.count - (natural.firstIndex(of: v.name) ?? natural.count))
}
let voice = all.filter { $0.name == wanted || $0.name == base }.max { quality($0) < quality($1) }
  ?? all.filter { natural.contains($0.name) || $0.quality != .default }.max { rank($0) < rank($1) }
  ?? AVSpeechSynthesisVoice(language: "en-US")!
let asked = voice.name == wanted || voice.name == base
let qName = voice.quality == .premium ? "premium" : voice.quality == .enhanced ? "enhanced" : "default"
FileHandle.standardError.write("voice: \(voice.name) (\(voice.language), \(qName))\(asked ? "" : " — \"\(wanted)\" isn't installed")\n".data(using: .utf8)!)

let synth = AVSpeechSynthesizer()
var outs: [Out] = []
for line in lines {
  let utt = AVSpeechUtterance(string: line.text)
  utt.voice = voice
  utt.rate = rate
  utt.prefersAssistiveTechnologySettings = false
  let url = outDir.appendingPathComponent("\(line.id).wav")
  var file: AVAudioFile? = nil
  var frames: AVAudioFramePosition = 0
  var sampleRate = 22050.0
  var bytesPerFrame = 2
  var marks: [(Int, NSRange)] = []
  let done = DispatchSemaphore(value: 0)
  synth.write(utt, toBufferCallback: { buf in
    guard let pcm = buf as? AVAudioPCMBuffer else { return }
    if pcm.frameLength == 0 { done.signal(); return }
    if file == nil {
      sampleRate = pcm.format.sampleRate
      bytesPerFrame = Int(pcm.format.streamDescription.pointee.mBytesPerFrame)
      file = try? AVAudioFile(forWriting: url, settings: pcm.format.settings, commonFormat: pcm.format.commonFormat, interleaved: pcm.format.isInterleaved)
    }
    try? file?.write(from: pcm)
    frames += AVAudioFramePosition(pcm.frameLength)
  }, toMarkerCallback: { ms in
    for m in ms where m.mark == .word { marks.append((m.byteSampleOffset, m.textRange)) }
  })
  while done.wait(timeout: .now() + 0.01) == .timedOut { RunLoop.current.run(until: Date().addingTimeInterval(0.01)) }
  file = nil
  let dur = Double(frames) / sampleRate
  let ns = line.text as NSString
  // byteSampleOffset counts bytes on some voices and samples on others: use whichever fits inside the audio.
  let maxOff = marks.map { $0.0 }.max() ?? 0
  let perSec = maxOff > Int(dur * sampleRate) + 1 ? sampleRate * Double(bytesPerFrame) : sampleRate
  var words: [Word] = []
  for (k, m) in marks.enumerated() {
    let start = Double(m.0) / perSec
    let end = k + 1 < marks.count ? Double(marks[k + 1].0) / perSec : dur
    words.append(Word(text: ns.substring(with: m.1), start: start, end: min(end, dur)))
  }
  outs.append(Out(id: line.id, file: url.path, duration: dur, words: words))
}
let enc = JSONEncoder()
FileHandle.standardOutput.write(try enc.encode(outs))
