// Comprehensive offensive word dictionary for post filtering
const OFFENSIVE_WORDS = [
  "fuck",
  "fucking",
  "fucker",
  "shit",
  "shitting",
  "bullshit",
  "bitch",
  "bitches",
  "bastard",
  "asshole",
  "dick",
  "dickhead",
  "cunt",
  "pussy",
  "whore",
  "slut",
  "nigger",
  "nigga",
  "faggot",
  "fag",
  "retard",
  "motherfucker",
  "cock",
  "cocksucker",
  "mcbc",
  "chutiya",
  "gandu",
  "madarchod",
  "bhenchod",
  "gaand",
  "lodu",
  "lauda",
  "harami",
  "bhosdike",
  "bhosda",
  "kamina",
  "saala",
];

export interface ModerationResult {
  isOffensive: boolean;
  matchedWords: string[];
}

export function checkOffensiveContent(text: string): ModerationResult {
  if (!text || !text.trim()) {
    return { isOffensive: false, matchedWords: [] };
  }

  // Normalize text: lowercase, replace numbers/symbols often used for obfuscation (@ -> a, $ -> s, ! -> i, etc.)
  const normalized = text
    .toLowerCase()
    .replace(/@/g, "a")
    .replace(/\$/g, "s")
    .replace(/!/g, "i")
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e");

  const matchedSet = new Set<string>();

  // Check each word using word boundary regex or substring matching for profane stems
  for (const word of OFFENSIVE_WORDS) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`\\b${escaped}\\b`, "i");
    if (regex.test(normalized) || normalized.includes(word)) {
      matchedSet.add(word);
    }
  }

  const matchedWords = Array.from(matchedSet);
  return {
    isOffensive: matchedWords.length > 0,
    matchedWords,
  };
}
