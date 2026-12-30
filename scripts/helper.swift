// Small companion of Plume. It relies on what macOS already offers on the
// device: nothing here reaches the network with the user's content.
//   mac-helper names              reads text on stdin, prints the names of people
//   mac-helper transcribe <wav>   prints the words of a French recording
//   mac-helper model              tells whether Apple Intelligence can write here
//   mac-helper write              reads {"system","prompt","warmth","most"} on stdin, prints one
//                                 JSON object per line while the text is written
import AVFoundation
import Foundation
import FoundationModels
import NaturalLanguage
import Speech

func fail(_ message: String) -> Never {
  FileHandle.standardError.write(Data(message.utf8))
  exit(1)
}
func answer(_ value: Any) {
  FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: value))
}
// Without the language model macOS finds no name and says nothing. Ask for it,
// and report a failure rather than an empty list that looks like a clean text.
func prepareNames(_ text: String) {
  let known: [NLLanguage] = [.french, .english, .german, .italian, .spanish, .portuguese]
  let guess = NLLanguageRecognizer.dominantLanguage(for: text) ?? .french
  let language = known.contains(guess) ? guess : .french
  func ready() -> Bool {
    NLTagger.availableTagSchemes(for: .word, language: language).contains(.nameType)
  }
  if ready() { return }
  let wait = DispatchSemaphore(value: 0)
  NLTagger.requestAssets(for: language, tagScheme: .nameType) { _, _ in wait.signal() }
  _ = wait.wait(timeout: .now() + 60)
  if !ready() {
    fail("macOS n’a pas encore le modèle qui repère les noms (\(language.rawValue)).")
  }
}
func names() {
  let text = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
  prepareNames(text)
  var found = Set<String>()
  let tagger = NLTagger(tagSchemes: [.nameType])
  // Line by line: a title or a list must not blur the sentence next to it.
  text.enumerateLines { line, _ in
    guard line.contains(where: { $0.isUppercase }) else { return }
    tagger.string = line
    tagger.enumerateTags(
      in: line.startIndex..<line.endIndex, unit: .word, scheme: .nameType,
      options: [.omitPunctuation, .omitWhitespace, .joinNames]
    ) { tag, range in
      if tag == .personalName { found.insert(String(line[range])) }
      return true
    }
  }
  answer(found.sorted())
}
@available(macOS 26, *)
func transcribe(_ path: String) async throws {
  guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: "fr_FR"))
  else { fail("Le français n’est pas disponible pour la dictée sur ce Mac.") }
  let transcriber = SpeechTranscriber(locale: locale, preset: .transcription)
  if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
    FileHandle.standardError.write(Data("installation\n".utf8))
    try await request.downloadAndInstall()
  }
  let analyzer = SpeechAnalyzer(modules: [transcriber])
  let words = Task {
    var text = ""
    for try await result in transcriber.results { text += String(result.text.characters) }
    return text
  }
  let file = try AVAudioFile(forReading: URL(fileURLWithPath: path))
  if let last = try await analyzer.analyzeSequence(from: file) {
    try await analyzer.finalizeAndFinish(through: last)
  } else {
    await analyzer.cancelAndFinishNow()
  }
  answer(["text": try await words.value.trimmingCharacters(in: .whitespacesAndNewlines)])
}

// The model built into macOS. SystemLanguageModel runs on this Mac only: the
// variant that uses Apple servers is another class, which is never used here.
func modelState() -> String {
  guard #available(macOS 26, *) else { return "macos" }
  switch SystemLanguageModel.default.availability {
  case .available:
    return SystemLanguageModel.default.supportsLocale(Locale(identifier: "fr_FR"))
      ? "ready" : "language"
  case .unavailable(.appleIntelligenceNotEnabled): return "off"
  case .unavailable(.modelNotReady): return "loading"
  default: return "device"
  }
}
func line(_ value: [String: String]) {
  answer(value)
  FileHandle.standardOutput.write(Data("\n".utf8))
}
@available(macOS 26, *)
func write() async {
  struct Request: Decodable { let system: String, prompt: String, warmth: Double, most: Int? }
  guard let request = try? JSONDecoder().decode(
    Request.self, from: FileHandle.standardInput.readDataToEndOfFile())
  else { fail("Demande illisible.") }
  // The notes are the user's own text: rewriting them is not publishing them.
  let model = SystemLanguageModel(guardrails: .permissiveContentTransformations)
  let session = LanguageModelSession(model: model, instructions: request.system)
  var text = ""
  do {
    let options = GenerationOptions(
      temperature: request.warmth, maximumResponseTokens: request.most)
    for try await part in session.streamResponse(to: request.prompt, options: options) {
      let next = part.content
      if next.hasPrefix(text) { line(["text": String(next.dropFirst(text.count))]) }
      text = next
    }
    line(["done": "stop", "all": text])
  } catch {
    // The names of these errors change with the version of macOS.
    let reason = String(describing: error).lowercased()
    if reason.contains("contextwindow") || reason.contains("contextsize") {
      line(text.isEmpty ? ["error": "long"] : ["done": "length", "all": text])
    } else if reason.contains("guardrail") || reason.contains("refus") {
      line(["error": "refused"])
    } else if reason.contains("language") && reason.contains("unsupported") {
      line(["error": "language"])
    } else {
      line(["error": error.localizedDescription])
    }
  }
}

let arguments = CommandLine.arguments
switch arguments.dropFirst().first {
case "names":
  names()
case "transcribe" where arguments.count == 3:
  guard #available(macOS 26, *) else { fail("La dictée demande macOS 26 ou une version plus récente.") }
  do { try await transcribe(arguments[2]) } catch { fail(error.localizedDescription) }
case "model":
  answer(["state": modelState()])
case "write":
  guard #available(macOS 26, *) else { fail("Apple Intelligence demande macOS 26.") }
  await write()
default:
  fail("Commande inconnue.")
}
