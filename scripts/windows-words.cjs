// The interface is written for the Mac. Its words change once, when the
// Windows app is packaged, rather than in every sentence of the code.
const rules = [
  [/⌘ \+ clic/g, "Ctrl + clic"],
  [/⌫/g, "Retour arrière"],
  // Before another key, then alone.
  [/[⌘⌃] (?=[\p{L}⌥⇧,])/gu, "Ctrl + "],
  [/⇧ (?=[\p{L}⌘⌥])/gu, "Maj + "],
  [/⌥ (?=[\p{L}⌘⇧])/gu, "Alt + "],
  [/[⌘⌃]/g, "Ctrl"],
  [/⇧/g, "Maj"],
  [/⌥/g, "Alt"],
  [/le Finder/g, "l’Explorateur"],
  [/barre des menus/g, "zone de notification, près de l’horloge,"],
  [
    /Ajoute Plume dans Réglages Système → Général → Ouverture\./g,
    "Vérifie Paramètres → Applications → Démarrage.",
  ],
  [/\bmacOS\b/g, "Windows"],
  [/\bMac\b/g, "PC"],
];
exports.forWindows = (text) =>
  rules.reduce((value, [from, to]) => value.replace(from, to), text);
