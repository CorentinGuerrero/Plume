// Small companion of Plume. It relies on what macOS already offers on the
// device: nothing here reaches the network with the user's content.
//   mac-helper names              reads text on stdin, prints the names of people
//   mac-helper transcribe <wav>   prints the words of a French recording
import AVFoundation
import Foundation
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

let arguments = CommandLine.arguments
switch arguments.dropFirst().first {
case "names":
  names()
case "transcribe" where arguments.count == 3:
  guard #available(macOS 26, *) else { fail("La dictée demande macOS 26 ou une version plus récente.") }
  do { try await transcribe(arguments[2]) } catch { fail(error.localizedDescription) }
default:
  fail("Commande inconnue.")
}
