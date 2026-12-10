export const stages = [
  "Wishlist",
  "Applied",
  "Interview",
  "Offer",
  "Closed",
] as const;
export type Stage = (typeof stages)[number];
export type Activity = { text: string; at: string };
export type Draft = {
  company: string;
  role: string;
  location: string;
  stage: Stage;
  nextAction: string;
  due: string;
  salary: string;
};
export type Application = Draft & {
  id: string;
  updated: string;
  archived: boolean;
  notes: Activity[];
  activity: Activity[];
};
export type InboxStatus = "Pending" | "Linked" | "Dismissed" | "Reviewed";
export type InboxItem = {
  id: string;
  sender: string;
  company: string;
  subject: string;
  excerpt: string;
  received: string;
  suggestion: string;
  suggestedRecordId: string;
  status: InboxStatus;
  recordId?: string;
};
export type AgendaEvent = {
  id: string;
  recordId: string;
  title: string;
  company: string;
  starts: string;
  ends: string;
  body: string;
};
export type Workspace = {
  records: Application[];
  inbox: InboxItem[];
  events: AgendaEvent[];
};
export type Change =
  | { type: "save"; id?: string; draft: Draft }
  | { type: "stage"; id: string; stage: Stage }
  | { type: "action"; id: string; nextAction: string }
  | { type: "archive" | "restore"; id: string }
  | { type: "note"; id: string; text: string }
  | {
      type: "inbox";
      id: string;
      status: Exclude<InboxStatus, "Pending">;
      recordId?: string;
    };
export const demoDate = "2026-12-10";
export const demoClock = `${demoDate}T09:00:00+08:00`;
export const zone = "Asia/Kuala_Lumpur";
export const emptyDraft: Draft = {
  company: "",
  role: "",
  location: "",
  stage: "Wishlist",
  nextAction: "",
  due: "",
  salary: "",
};
