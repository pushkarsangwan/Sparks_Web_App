import { loadSettings } from "./settings";

const DRAFTS_KEY = "sparks_studio_drafts";

export interface StudioDraft {
  id: string;
  title: string;
  templateId: string;
  stage: number;
  answers: Record<string, any>;
  createdAt: string;
  updatedAt: string;
  completionPercentage: number;
}

export interface IdeaDocument {
  title: string;
  coreConcept: string;
  problemOpportunity: string;
  proposedSolution: string;
  howItWorks: string;
  potentialChallenges: string;
  collaborationOpportunities: string;
  developmentStage: string;
}

export const TEMPLATES = [
  {
    id: "problem-solver",
    name: "Problem Solver",
    icon: "🔍",
    description: "Turn a problem you've noticed into a structured solution.",
    estimatedTime: "10 min",
    suitableFor: "Anyone who has spotted an issue worth fixing",
    stages: 6,
  },
  {
    id: "product-innovation",
    name: "Product & Innovation",
    icon: "💡",
    description: "Develop a new product concept from initial idea to viable concept.",
    estimatedTime: "12 min",
    suitableFor: "Builders and makers with product ideas",
    stages: 6,
  },
  {
    id: "technology-engineering",
    name: "Technology & Engineering",
    icon: "⚙️",
    description: "Structure a technical concept or engineering approach.",
    estimatedTime: "15 min",
    suitableFor: "Engineers and technical thinkers",
    stages: 6,
  },
  {
    id: "campus-improvement",
    name: "Campus Improvement",
    icon: "🏫",
    description: "Shape an idea to improve campus life.",
    estimatedTime: "8 min",
    suitableFor: "Students who want to enhance their university",
    stages: 6,
  },
  {
    id: "social-impact",
    name: "Social Impact",
    icon: "🤝",
    description: "Build an idea that creates positive change in communities.",
    estimatedTime: "10 min",
    suitableFor: "Changemakers and community builders",
    stages: 6,
  },
  {
    id: "research-exploration",
    name: "Research & Exploration",
    icon: "🔬",
    description: "Structure a research question or exploratory project.",
    estimatedTime: "12 min",
    suitableFor: "Researchers and curious minds",
    stages: 6,
  },
  {
    id: "creative-concepts",
    name: "Creative Concepts",
    icon: "🎨",
    description: "Give shape to a creative or artistic vision.",
    estimatedTime: "10 min",
    suitableFor: "Artists, designers, and creative thinkers",
    stages: 6,
  },
  {
    id: "open-exploration",
    name: "Open Exploration",
    icon: "🌌",
    description: "Free-form idea development with minimal structure.",
    estimatedTime: "8 min",
    suitableFor: "Anyone who wants complete freedom",
    stages: 6,
  },
];

export const STAGE_CONFIG = [
  {
    id: 1,
    title: "The Thought",
    shortTitle: "Thought",
    heading: "Let's start with what's on your mind.",
    description: "Forget about making it sound impressive. Just describe whatever you've been thinking about. Even a half-formed thought is a good starting point.",
    question: "What is that one thing you've been thinking about?",
    placeholder: "It could be a problem you've noticed, something you'd like to create, an improvement you've imagined, or simply a random thought that you find interesting...",
    optionalPrompts: [
      "Something that bothers me...",
      "Something I wish existed...",
      "Something I want to improve...",
      "Something I've always wanted to explore...",
      "Something that could make life easier...",
      "Something completely new...",
    ],
    additionalQuestion: "How developed is this thought?",
    additionalOptions: [
      { id: "just-thought", label: "Just a Thought", description: "I have a vague concept" },
      { id: "emerging-idea", label: "An Emerging Idea", description: "I know roughly what I want" },
      { id: "clear-direction", label: "A Clear Direction", description: "I have a fairly specific concept" },
      { id: "almost-project", label: "Almost a Project", description: "I know what I want to build, but need structure" },
    ],
  },
  {
    id: 2,
    title: "Understanding the Problem",
    shortTitle: "Problem",
    heading: "Let's understand what you're trying to change.",
    description: "Most meaningful ideas begin with a question, an inconvenience, a gap, or an opportunity. Let's understand what lies behind yours.",
    questions: [
      {
        key: "inspiration",
        label: "What inspired this idea?",
        type: "select",
        options: [
          { id: "personal-problem", label: "A problem I personally experienced" },
          { id: "observation", label: "Something I observed around me" },
          { id: "others-problem", label: "A problem faced by other people" },
          { id: "improve-existing", label: "An existing solution that could be improved" },
          { id: "curiosity", label: "Pure curiosity or experimentation" },
          { id: "other", label: "Something else" },
        ],
      },
      {
        key: "beneficiaries",
        label: "Who do you think would benefit from this idea?",
        type: "multi-select",
        options: [
          { id: "students", label: "University students" },
          { id: "teachers", label: "Teachers and researchers" },
          { id: "communities", label: "Local communities" },
          { id: "businesses", label: "Businesses and organisations" },
          { id: "particular-group", label: "A particular group of people" },
          { id: "everyone", label: "Everyone" },
          { id: "not-sure", label: "Not sure yet" },
        ],
      },
      {
        key: "missing",
        label: "What is currently missing?",
        type: "textarea",
        placeholder: "What makes the current situation inconvenient, inefficient, incomplete, or interesting enough to explore?",
      },
      {
        key: "importance",
        label: "How important do you think this problem or opportunity is?",
        type: "select",
        options: [
          { id: "minor", label: "Minor inconvenience" },
          { id: "worth-improving", label: "Worth improving" },
          { id: "significant", label: "A significant problem" },
          { id: "serious", label: "Something that deserves serious attention" },
          { id: "unsure", label: "I'm not sure" },
        ],
      },
    ],
    reflectiveQuestions: [
      "Why do you think this problem exists?",
      "What happens if nothing changes?",
      "Have you noticed anyone else experiencing the same thing?",
    ],
  },
  {
    id: 3,
    title: "Envisioning the Solution",
    shortTitle: "Solution",
    heading: "Imagine what could exist instead.",
    description: "Forget the technical limitations for a moment. If you could make your idea work exactly as you imagined, what would the result look like?",
    questions: [
      {
        key: "solutionType",
        label: "What do you imagine your idea becoming?",
        type: "select",
        options: [
          { id: "web-app", label: "A website or application" },
          { id: "physical-product", label: "A physical product" },
          { id: "service", label: "A service" },
          { id: "research-project", label: "A research project" },
          { id: "system-process", label: "A system or process" },
          { id: "event-initiative", label: "An event or initiative" },
          { id: "experiment", label: "A scientific or technical experiment" },
          { id: "other", label: "Something else" },
          { id: "unsure", label: "I'm not sure yet" },
        ],
      },
      {
        key: "idealOutcome",
        label: "Describe your ideal outcome",
        type: "textarea",
        placeholder: "Paint a picture of what success looks like...",
      },
      {
        key: "interaction",
        label: "How would someone interact with or benefit from your idea?",
        type: "textarea",
        placeholder: "Describe the user experience or benefit...",
      },
      {
        key: "differentiation",
        label: "What would make your solution different from existing alternatives?",
        type: "textarea",
        placeholder: "What's unique about your approach? (Optional)",
        optional: true,
      },
    ],
    comparisonPrompt: {
      today: "What does the situation look like currently?",
      vision: "What would you like it to look like?",
    },
  },
  {
    id: 4,
    title: "Exploring the Approach",
    shortTitle: "Approach",
    heading: "Let's explore how it might come together.",
    description: "You don't need to know exactly how to build your idea. This stage is simply about exploring possible directions.",
    questions: [
      {
        key: "resources",
        label: "What would your idea need to work?",
        type: "multi-select",
        options: [
          { id: "software", label: "Software or programming" },
          { id: "hardware", label: "Hardware or physical components" },
          { id: "research", label: "Scientific research" },
          { id: "design", label: "Design and creativity" },
          { id: "data", label: "Data and analysis" },
          { id: "people", label: "People and collaboration" },
          { id: "funding", label: "Funding or resources" },
          { id: "other", label: "Other" },
        ],
      },
      {
        key: "approachKnown",
        label: "Do you already have an approach in mind?",
        type: "select",
        options: [
          { id: "yes", label: "Yes, I know how I want to approach it" },
          { id: "rough", label: "I have a rough direction" },
          { id: "multiple", label: "I have multiple possible approaches" },
          { id: "not-yet", label: "I haven't figured that out yet" },
        ],
      },
      {
        key: "implementation",
        label: "Describe anything you've already imagined about its implementation",
        type: "textarea",
        placeholder: "Any technical details, tools, or methods you've considered... (Optional)",
        optional: true,
      },
      {
        key: "biggestChallenge",
        label: "What might be the biggest challenge?",
        type: "select",
        options: [
          { id: "technical", label: "Technical complexity" },
          { id: "resources", label: "Lack of resources" },
          { id: "knowledge", label: "Lack of knowledge" },
          { id: "collaborators", label: "Finding collaborators" },
          { id: "time", label: "Time constraints" },
          { id: "unsure", label: "Not sure yet" },
          { id: "other", label: "Other" },
        ],
      },
    ],
  },
  {
    id: 5,
    title: "Collaboration and Possibilities",
    shortTitle: "Collaboration",
    heading: "Could this idea become something bigger?",
    description: "Some ideas are best explored independently. Others become much more interesting when different people bring their skills and perspectives together.",
    questions: [
      {
        key: "workPreference",
        label: "How would you prefer to work on this idea?",
        type: "select",
        options: [
          { id: "independent", label: "Independently" },
          { id: "small-team", label: "With a small team" },
          { id: "open", label: "With anyone interested in contributing" },
          { id: "complementary", label: "With someone who has complementary skills" },
          { id: "open-possibilities", label: "I'm open to possibilities" },
        ],
      },
      {
        key: "collaboratorTypes",
        label: "What kind of collaborators might you need?",
        type: "multi-select",
        options: [
          { id: "developers", label: "Developers" },
          { id: "designers", label: "Designers" },
          { id: "researchers", label: "Researchers" },
          { id: "engineers", label: "Engineers" },
          { id: "business", label: "Business and management enthusiasts" },
          { id: "writers", label: "Writers and content creators" },
          { id: "academic", label: "People from different academic backgrounds" },
          { id: "anyone", label: "Anyone interested in the concept" },
        ],
      },
      {
        key: "personalContribution",
        label: "What would you personally like to contribute?",
        type: "textarea",
        placeholder: "Your skills, time, perspective...",
      },
      {
        key: "usefulSkills",
        label: "What skills or expertise would be useful for this idea?",
        type: "textarea",
        placeholder: "Technical skills, domain knowledge, soft skills... (Optional)",
        optional: true,
      },
      {
        key: "intention",
        label: "What is your current intention?",
        type: "select",
        options: [
          { id: "share", label: "I just want to share the idea" },
          { id: "explore", label: "I want to explore it further" },
          { id: "collaborate", label: "I am actively looking for collaborators" },
          { id: "build", label: "I want to start building it" },
          { id: "feedback", label: "I am looking for feedback" },
        ],
      },
    ],
  },
  {
    id: 6,
    title: "The Final Idea",
    shortTitle: "Final",
    heading: "Your thought is taking shape.",
    description: "Let's bring everything together into a clear description of what you've imagined.",
    isFinal: true,
  },
];

export function loadDrafts(): StudioDraft[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    const parsed = raw ? (JSON.parse(raw) as StudioDraft[]) : [];
    // De-dupe by id (older duplicate-draft bug could pile up copies);
    // keep the most recently updated copy of each id.
    const seen = new Map<string, StudioDraft>();
    for (const d of parsed) {
      const existing = seen.get(d.id);
      if (!existing || new Date(d.updatedAt).getTime() > new Date(existing.updatedAt).getTime()) {
        seen.set(d.id, d);
      }
    }
    const unique = Array.from(seen.values());
    if (unique.length !== parsed.length) {
      unique.sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
      localStorage.setItem(DRAFTS_KEY, JSON.stringify(unique));
    }
    return unique.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  } catch {
    return [];
  }
}

export function saveDrafts(drafts: StudioDraft[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
  window.dispatchEvent(new Event("sparks:studio-drafts-updated"));
}

export function addDraft(draft: Omit<StudioDraft, "id" | "createdAt" | "updatedAt">): StudioDraft {
  const now = new Date().toISOString();
  const newDraft: StudioDraft = {
    ...draft,
    id: `draft-${Date.now()}`,
    createdAt: now,
    updatedAt: now,
  };
  const current = loadDrafts();
  saveDrafts([newDraft, ...current]);
  return newDraft;
}

export function updateDraft(id: string, updates: Partial<StudioDraft>): StudioDraft | null {
  const drafts = loadDrafts();
  const index = drafts.findIndex((d) => d.id === id);
  if (index === -1) return null;
  const updated = { ...drafts[index], ...updates, updatedAt: new Date().toISOString() };
  drafts[index] = updated;
  saveDrafts(drafts);
  return updated;
}

export function deleteDraft(id: string): void {
  const drafts = loadDrafts().filter((d) => d.id !== id);
  saveDrafts(drafts);
}

export function getDraft(id: string): StudioDraft | null {
  const drafts = loadDrafts();
  return drafts.find((d) => d.id === id) || null;
}

export function generateIdeaDocument(answers: Record<string, any>): IdeaDocument {
  const getVal = (key: string, def = "") => answers[key] ?? def;
  const getArr = (key: string) => answers[key] ? (Array.isArray(answers[key]) ? answers[key].join(", ") : answers[key]) : "";

  const developmentStageMap: Record<string, string> = {
    "just-thought": "Just a Thought — I have a vague concept",
    "emerging-idea": "An Emerging Idea — I know roughly what I want",
    "clear-direction": "A Clear Direction — I have a fairly specific concept",
    "almost-project": "Almost a Project — I know what I want to build, but need structure",
  };

  return {
    title: getVal("title") || "Untitled Idea",
    coreConcept: `${getVal("thought")}\n\nDevelopment Stage: ${developmentStageMap[getVal("developmentStage")] || getVal("developmentStage")}`,
    problemOpportunity: `Inspiration: ${getArr("inspiration")}\n\nBeneficiaries: ${getArr("beneficiaries")}\n\nWhat's Missing: ${getVal("missing")}\n\nImportance: ${getVal("importance")}`,
    proposedSolution: `Solution Type: ${getVal("solutionType")}\n\nIdeal Outcome: ${getVal("idealOutcome")}\n\nInteraction & Benefit: ${getVal("interaction")}\n\nDifferentiation: ${getVal("differentiation") || "Not specified"}`,
    howItWorks: `Resources Needed: ${getArr("resources")}\n\nApproach: ${getVal("approachKnown")}\n\nImplementation Details: ${getVal("implementation") || "Not specified"}\n\nBiggest Challenge: ${getVal("biggestChallenge")}`,
    potentialChallenges: `Biggest Challenge: ${getVal("biggestChallenge")}\n\nResources: ${getArr("resources")}\n\nApproach Confidence: ${getVal("approachKnown")}`,
    collaborationOpportunities: `Work Preference: ${getVal("workPreference")}\n\nCollaborators Needed: ${getArr("collaboratorTypes")}\n\nPersonal Contribution: ${getVal("personalContribution")}\n\nUseful Skills: ${getVal("usefulSkills") || "Not specified"}\n\nIntention: ${getVal("intention")}`,
    developmentStage: developmentStageMap[getVal("developmentStage")] || getVal("developmentStage"),
  };
}

export function mapIdeaToSpark(doc: IdeaDocument): Omit<Spark, "id" | "likes" | "commentsCount" | "sharesCount" | "savesCount" | "createdAt" | "updatedAt"> {
  return {
    authorEntryNumber: "",
    authorName: "",
    authorAvatarUrl: undefined,
    category: "Open Exploration",
    title: doc.title,
    body: `${doc.coreConcept}\n\n---\n\n**The Problem / Opportunity**\n${doc.problemOpportunity}\n\n---\n\n**The Proposed Solution**\n${doc.proposedSolution}\n\n---\n\n**How It Could Work**\n${doc.howItWorks}\n\n---\n\n**Potential Challenges**\n${doc.potentialChallenges}\n\n---\n\n**Collaboration Opportunities**\n${doc.collaborationOpportunities}`,
    mediaUrls: [],
    mediaTypes: [],
    tags: [],
  };
}

import { Spark } from "@/types/index";