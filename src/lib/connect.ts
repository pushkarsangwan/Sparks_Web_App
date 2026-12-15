import { CallCategory, PresetLocation, LocationExtraField, VisibilityScope } from "@/types/index";

/* ---------------------------------------------------------------------------
 * Sparks Connect — Constants
 * ------------------------------------------------------------------------- */

export const CALL_CATEGORIES: {
  id: CallCategory;
  name: string;
  icon: string;
  color: string;
  description: string;
  defaultExpiryHours: number;
  order: number;
}[] = [
  {
    id: "trips",
    name: "Trips / Out-of-campus Tours",
    icon: "MapPin",
    color: "#3B82F6",
    description: "Plan trips and tours with fellow students",
    defaultExpiryHours: 4, // Same-day: 4h, Another day: 24h (user chooses)
    order: 1,
  },
  {
    id: "meetups",
    name: "Casual Meetups",
    icon: "Coffee",
    color: "#10B981",
    description: "Casual hangouts and meetups on campus",
    defaultExpiryHours: 2,
    order: 2,
  },
  {
    id: "event-preparation",
    name: "Event Preparation",
    icon: "Calendar",
    color: "#8B5CF6",
    description: "Find help for event organization and preparation",
    defaultExpiryHours: 24,
    order: 3,
  },
  {
    id: "party-invites",
    name: "Party Invites",
    icon: "Music",
    color: "#F472B6",
    description: "Invite others to parties and gatherings",
    defaultExpiryHours: 2,
    order: 4,
  },
  {
    id: "temporary-recruitment",
    name: "Temporary Recruitment",
    icon: "Users",
    color: "#F59E0B",
    description: "Short-term tasks and temporary collaboration",
    defaultExpiryHours: 48,
    order: 5,
  },
  {
    id: "study-notes",
    name: "Study Notes / Resource Requests",
    icon: "BookOpen",
    color: "#06B6D4",
    description: "Request study materials, notes, and resources",
    defaultExpiryHours: 12,
    order: 6,
  },
];

export const EXPIRY_OPTIONS = [
  { label: "1 hour", hours: 1 },
  { label: "2 hours", hours: 2 },
  { label: "4 hours", hours: 4 },
  { label: "8 hours", hours: 8 },
  { label: "12 hours", hours: 12 },
  { label: "1 day", hours: 24 },
  { label: "2 days", hours: 48 },
  { label: "3 days", hours: 72 },
];

export const MAX_EXPIRY_HOURS = 72;

/* ---------------------------------------------------------------------------
 * Preset Campus Locations
 * ------------------------------------------------------------------------- */

const roomNumberField: LocationExtraField = {
  id: "roomNumber",
  label: "Room Number (optional)",
  type: "text",
  required: false,
  placeholder: "e.g., 101, A-204",
};

const sabBlockField: LocationExtraField = {
  id: "sabBlock",
  label: "Block",
  type: "select",
  options: ["A", "B", "C"],
  required: true,
};

const sabFloorField: LocationExtraField = {
  id: "sabFloor",
  label: "Floor Number",
  type: "text",
  required: true,
  placeholder: "e.g., 1, 2, 3",
};

const hostelWingField: LocationExtraField = {
  id: "hostelWing",
  label: "Wing",
  type: "select",
  options: ["East", "West"],
  required: true,
};

export const PRESET_LOCATIONS: PresetLocation[] = [
  {
    id: "admin-block",
    name: "ADMIN BLOCK",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "amul",
    name: "AMUL",
    hasRoomNumber: false,
  },
  {
    id: "annapurna-hall",
    name: "ANNAPURNA HALL",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "auditorium",
    name: "AUDITORIUM",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "beas-hostel",
    name: "BEAS HOSTEL",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [hostelWingField, roomNumberField],
  },
  {
    id: "brahmaputra-hostel",
    name: "BRAHMAPUTRA HOSTEL",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "canteen",
    name: "CANTEEN",
    hasRoomNumber: false,
  },
  {
    id: "chemical-block",
    name: "CHEMICAL BLOCK",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "chenab-hostel",
    name: "CHENAB HOSTEL",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [hostelWingField, roomNumberField],
  },
  {
    id: "chintpurni-girls-hostel",
    name: "CHINTPURNI GIRLS HOSTEL",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "cs-block",
    name: "CS BLOCK",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "csb",
    name: "CSB",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "duc",
    name: "DUC",
    hasRoomNumber: false,
  },
  {
    id: "electrical-block",
    name: "ELECTRICAL BLOCK",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "library",
    name: "LIBRARY",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "lhc",
    name: "LHC (Lecture Hall Complex)",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "lhc-circle",
    name: "LHC CIRCLE",
    hasRoomNumber: false,
  },
  {
    id: "loc",
    name: "LOC",
    hasRoomNumber: false,
  },
  {
    id: "mechanical-block",
    name: "MECHANICAL BLOCK",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "raavi-girls-hostel",
    name: "RAAVI GIRLS HOSTEL",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "sab",
    name: "SAB (Super Academic Block)",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [sabBlockField, sabFloorField, roomNumberField],
  },
  {
    id: "sab-open-area",
    name: "SAB OPEN AREA",
    hasRoomNumber: false,
  },
  {
    id: "shivalik-mess",
    name: "SHIVALIK MESS",
    hasRoomNumber: false,
  },
  {
    id: "sports-complex",
    name: "SPORTS COMPLEX",
    hasRoomNumber: false,
  },
  {
    id: "student-activity-centre",
    name: "STUDENT ACTIVITY CENTRE",
    hasRoomNumber: false,
  },
  {
    id: "sutlej-hostel",
    name: "SUTLEJ HOSTEL",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [hostelWingField, roomNumberField],
  },
  {
    id: "t6-girls-hostel",
    name: "T6 GIRLS HOSTEL",
    hasRoomNumber: true,
    roomMaxLength: 10,
    extraFields: [roomNumberField],
  },
  {
    id: "campus-main-gate",
    name: "CAMPUS MAIN GATE",
    hasRoomNumber: false,
  },
];

/* ---------------------------------------------------------------------------
 * Category-specific form field configurations
 * ------------------------------------------------------------------------- */

export interface CallFormField {
  id: string;
  label: string;
  type: "text" | "textarea" | "datetime" | "number" | "select" | "location" | "visibility";
  required: boolean;
  placeholder?: string;
  options?: { value: string; label: string }[];
  dependsOn?: string; // Show only if another field has value
  validation?: {
    min?: number;
    max?: number;
    pattern?: string;
    maxLength?: number;
  };
}

export const CATEGORY_FIELDS: Record<CallCategory, CallFormField[]> = {
  trips: [
    { id: "title", label: "Title", type: "text", required: true, placeholder: "e.g., Weekend trip to Manali", validation: { maxLength: 80 } },
    { id: "description", label: "Description (optional)", type: "textarea", required: false, placeholder: "Brief overview of the trip..." },
    { id: "destination", label: "Destination", type: "text", required: true, placeholder: "e.g., Manali, Himachal Pradesh" },
    { id: "dateTime", label: "Date & Time", type: "datetime", required: true },
    { id: "capacity", label: "Available Seats", type: "number", required: true, placeholder: "e.g., 4", validation: { min: 1, max: 50 } },
    { id: "additionalDetails", label: "Additional Details (optional)", type: "textarea", required: false, placeholder: "Budget, transport, what to bring..." },
    { id: "expiryHours", label: "Expiry Duration", type: "select", required: true, options: EXPIRY_OPTIONS.map((o) => ({ value: String(o.hours), label: o.label })) },
  ],
  meetups: [
    { id: "title", label: "Title", type: "text", required: true, placeholder: "e.g., Evening Coffee Meetup", validation: { maxLength: 80 } },
    { id: "description", label: "Description (optional)", type: "textarea", required: false, placeholder: "What's the meetup about?" },
    { id: "purpose", label: "Purpose of Meetup", type: "text", required: true, placeholder: "e.g., Project discussion, casual catch-up" },
    { id: "location", label: "Location", type: "location", required: true },
    { id: "dateTime", label: "Date & Time", type: "datetime", required: true },
    { id: "capacity", label: "Available Seats", type: "number", required: true, placeholder: "e.g., 6", validation: { min: 1, max: 50 } },
    { id: "additionalDetails", label: "Additional Details (optional)", type: "textarea", required: false, placeholder: "Anything else participants should know..." },
    { id: "expiryHours", label: "Expiry Duration", type: "select", required: true, options: EXPIRY_OPTIONS.map((o) => ({ value: String(o.hours), label: o.label })) },
  ],
  "event-preparation": [
    { id: "title", label: "Title", type: "text", required: true, placeholder: "e.g., Tech Fest Volunteer Call", validation: { maxLength: 80 } },
    { id: "description", label: "Description (optional)", type: "textarea", required: false, placeholder: "Brief overview..." },
    { id: "eventName", label: "Event Name", type: "text", required: true, placeholder: "e.g., Annual Tech Fest 2025" },
    { id: "helpNeeded", label: "What kind of help is needed?", type: "textarea", required: true, placeholder: "e.g., Stage setup, registration desk, logistics..." },
    { id: "location", label: "Location", type: "location", required: true },
    { id: "dateTime", label: "Date & Time", type: "datetime", required: true },
    { id: "capacity", label: "Number of People Required", type: "number", required: true, placeholder: "e.g., 10", validation: { min: 1, max: 100 } },
    { id: "additionalDetails", label: "Additional Details (optional)", type: "textarea", required: false, placeholder: "Perks, timings, contact person..." },
    { id: "expiryHours", label: "Expiry Duration", type: "select", required: true, options: EXPIRY_OPTIONS.map((o) => ({ value: String(o.hours), label: o.label })) },
  ],
  "party-invites": [
    { id: "title", label: "Title", type: "text", required: true, placeholder: "e.g., End-of-Sem Bash", validation: { maxLength: 80 } },
    { id: "description", label: "Description (optional)", type: "textarea", required: false, placeholder: "Party details..." },
    { id: "purpose", label: "Purpose / Type of Gathering", type: "text", required: true, placeholder: "e.g., Birthday, Farewell, Celebration" },
    { id: "location", label: "Location", type: "location", required: true },
    { id: "dateTime", label: "Date & Time", type: "datetime", required: true },
    { id: "capacity", label: "Available Seats", type: "number", required: true, placeholder: "e.g., 20", validation: { min: 1, max: 100 } },
    { id: "additionalDetails", label: "Additional Details (optional)", type: "textarea", required: false, placeholder: "Dress code, BYOB, theme..." },
    { id: "expiryHours", label: "Expiry Duration", type: "select", required: true, options: EXPIRY_OPTIONS.map((o) => ({ value: String(o.hours), label: o.label })) },
  ],
  "temporary-recruitment": [
    { id: "title", label: "Title", type: "text", required: true, placeholder: "e.g., Need Designer for 2-Day Hackathon", validation: { maxLength: 80 } },
    { id: "description", label: "Description (optional)", type: "textarea", required: false, placeholder: "Brief overview..." },
    { id: "taskDescription", label: "Task Description", type: "textarea", required: true, placeholder: "What needs to be done?" },
    { id: "skillsRequired", label: "Skills / Requirements (optional)", type: "textarea", required: false, placeholder: "e.g., Figma, React, UI/UX experience" },
    { id: "location", label: "Location (if applicable)", type: "location", required: false },
    { id: "dateTime", label: "Date & Time / Expected Duration", type: "datetime", required: true },
    { id: "duration", label: "Expected Duration (optional)", type: "text", required: false, placeholder: "e.g., 2 days, 4 hours daily" },
    { id: "capacity", label: "Number of People Required", type: "number", required: true, placeholder: "e.g., 3", validation: { min: 1, max: 20 } },
    { id: "compensation", label: "What will participants receive in return?", type: "textarea", required: true, placeholder: "e.g., Certificate, stipend, experience, swag, food..." },
    { id: "additionalDetails", label: "Additional Details (optional)", type: "textarea", required: false, placeholder: "Anything else..." },
    { id: "expiryHours", label: "Expiry Duration", type: "select", required: true, options: EXPIRY_OPTIONS.map((o) => ({ value: String(o.hours), label: o.label })) },
  ],
  "study-notes": [
    { id: "title", label: "Title", type: "text", required: true, placeholder: "e.g., Need MA101 Lecture Notes", validation: { maxLength: 80 } },
    { id: "description", label: "Description (optional)", type: "textarea", required: false, placeholder: "What specifically are you looking for?" },
    { id: "resourceRequired", label: "Resource Required", type: "textarea", required: true, placeholder: "e.g., Complete lecture notes for MA101, assignments, previous year papers..." },
    { id: "subjectCourse", label: "Subject / Course (optional)", type: "text", required: false, placeholder: "e.g., MA101 - Mathematics I" },
    { id: "visibilityScope", label: "Who should be able to see this Call?", type: "visibility", required: true, options: [
      { value: "my-year", label: "Only students from my year" },
      { value: "any-year", label: "Students from any year" },
      { value: "any-degree", label: "Students from any degree/program" },
    ] },
    { id: "additionalDetails", label: "Additional Details (optional)", type: "textarea", required: false, placeholder: "Preferred format, deadline, what you can offer in return..." },
    { id: "expiryHours", label: "Expiry Duration", type: "select", required: true, options: EXPIRY_OPTIONS.map((o) => ({ value: String(o.hours), label: o.label })) },
  ],
};

/* ---------------------------------------------------------------------------
 * Visibility scope options for Study Notes
 * ------------------------------------------------------------------------- */

export const VISIBILITY_OPTIONS: { value: VisibilityScope; label: string; description: string }[] = [
  { value: "my-year", label: "Only students from my year", description: "Visible to students in the same batch/year as you" },
  { value: "any-year", label: "Students from any year", description: "Visible to all students regardless of year" },
  { value: "any-degree", label: "Students from any degree/program", description: "Visible to all students across all programs" },
];

/* ---------------------------------------------------------------------------
 * Helper functions
 * ------------------------------------------------------------------------- */

export function getPresetLocationById(id: string): PresetLocation | undefined {
  return PRESET_LOCATIONS.find((loc) => loc.id === id);
}

export function getPresetLocationByName(name: string): PresetLocation | undefined {
  return PRESET_LOCATIONS.find((loc) => loc.name.toLowerCase() === name.toLowerCase());
}

export function searchPresetLocations(query: string): PresetLocation[] {
  const lower = query.toLowerCase().trim();
  if (!lower) return PRESET_LOCATIONS;
  return PRESET_LOCATIONS.filter((loc) =>
    loc.name.toLowerCase().includes(lower) || loc.id.toLowerCase().includes(lower)
  );
}

export function getCategoryConfig(category: CallCategory) {
  return CALL_CATEGORIES.find((c) => c.id === category);
}

export function validateRoomNumber(roomNumber: string, maxLength: number = 10): boolean {
  if (!roomNumber) return true;
  return roomNumber.length <= maxLength && /^[A-Za-z0-9\s\-]+$/.test(roomNumber);
}

export function formatExpiryDate(hours: number): string {
  const date = new Date();
  date.setHours(date.getHours() + hours);
  return date.toISOString();
}

export function getHalfwayPoint(expiresAt: string): Date {
  const expiry = new Date(expiresAt);
  const now = new Date();
  const halfway = new Date(now.getTime() + (expiry.getTime() - now.getTime()) / 2);
  return halfway;
}

export function isExpired(expiresAt: string): boolean {
  return new Date(expiresAt) <= new Date();
}

export function getTimeUntilExpiry(expiresAt: string): { hours: number; minutes: number; expired: boolean } {
  const now = new Date();
  const expiry = new Date(expiresAt);
  const diffMs = expiry.getTime() - now.getTime();
  if (diffMs <= 0) return { hours: 0, minutes: 0, expired: true };
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  return { hours, minutes, expired: false };
}