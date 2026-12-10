import type { Application, Draft, Workspace } from "./model";
import { demoDate } from "./model";

const seed: (Draft & {
  note: string;
  origin: string;
  nextAction: string;
  due: string;
})[] = [
  {
    company: "Sela Embun Studio",
    role: "Product Designer",
    location: "Kuala Lumpur · Hybrid",
    stage: "Interviewing",
    nextAction: "Review portfolio walkthrough",
    due: demoDate,
    salary: "8500",
    note: "Lead with the checkout accessibility case study. Keep the opening to five minutes and explain the research trade-offs.",
    origin: "Portfolio interview scheduled",
  },
  {
    company: "Ranting Kaca Systems",
    role: "Frontend Engineer",
    location: "Petaling Jaya · Hybrid",
    stage: "Applied",
    nextAction: "Send recruiter follow-up",
    due: demoDate,
    salary: "9200",
    note: "Ask how the team measures accessibility in their component library and what ownership looks like after onboarding.",
    origin: "Application submitted",
  },
  {
    company: "Laman Pijar Analytics",
    role: "Data Analyst",
    location: "Cyberjaya · On-site",
    stage: "Screening",
    nextAction: "Confirm technical screen",
    due: demoDate,
    salary: "7400",
    note: "Brush up on window functions, then prepare a short example of explaining a noisy metric to operations.",
    origin: "Technical screen proposed",
  },
  {
    company: "Nira Pesisir Labs",
    role: "UX Researcher",
    location: "George Town · Hybrid",
    stage: "Offered",
    nextAction: "Review offer terms",
    due: "2026-12-11",
    salary: "8100",
    note: "Clarify hybrid days and the professional development allowance before responding.",
    origin: "Written offer noted",
  },
  {
    company: "Teras Mendung Works",
    role: "Design Systems Lead",
    location: "Shah Alam · Remote",
    stage: "Interested",
    nextAction: "Tailor case study summary",
    due: "2026-12-14",
    salary: "12000",
    note: "Prioritise work with design token adoption and cross-team governance.",
    origin: "Added to applications",
  },
  {
    company: "Lintas Damar Digital",
    role: "Technical Writer",
    location: "Johor Bahru · Remote",
    stage: "Applied",
    nextAction: "Check application status",
    due: "2026-12-15",
    salary: "6800",
    note: "Shared API onboarding samples and a short documentation audit.",
    origin: "Application submitted",
  },
  {
    company: "Ruang Bayang Commerce",
    role: "Product Operations Associate",
    location: "Subang Jaya · On-site",
    stage: "Withdrawn",
    nextAction: "",
    due: "",
    salary: "6200",
    note: "Pause here. The role required more travel than expected.",
    origin: "Application withdrawn",
  },
];
const records: Application[] = seed.map(
  ({ note, origin, nextAction, due, ...draft }, i) => {
    const at = `2026-12-${String(9 - i).padStart(2, "0")}T15:00:00+08:00`;
    return {
      ...draft,
      id: `r${i + 1}`,
      updated: at,
      archived: false,
      held: i === 5,
      tasks: [
        ...(nextAction
          ? [
              {
                id: `seed-${i + 1}`,
                title: nextAction,
                due,
                priority: "normal" as const,
                completed: false,
              },
            ]
          : []),
        ...(i === 0
          ? [
              {
                id: "seed-1b",
                title: "Gather panel questions",
                due: "",
                priority: "low" as const,
                completed: false,
              },
            ]
          : []),
      ],
      notes: [{ text: note, at }],
      activity: [{ text: origin, at }],
    };
  },
);
export const fixtures: Workspace = {
  records,
  inbox: [
    {
      id: "i1",
      sender: "Alia Suriani",
      company: "Laman Pijar Analytics",
      subject: "Technical screen: please confirm",
      excerpt:
        "Could you join a technical screen on 10 December at 15:00 MYT? Please let us know whether that time works for you.",
      received: "2026-12-10T08:40:00+08:00",
      suggestion:
        "Link the proposed technical screen to the Data Analyst application. This won’t confirm the interview.",
      suggestedRecordId: "r3",
      status: "Pending",
    },
    {
      id: "i2",
      sender: "Irfan Zaim",
      company: "Sela Embun Studio",
      subject: "Portfolio interview outline",
      excerpt:
        "The panel would like to hear about one project in depth. A short walkthrough and notes on your process will be enough.",
      received: "2026-12-09T16:20:00+08:00",
      suggestion:
        "Link the portfolio interview brief to the Product Designer application.",
      suggestedRecordId: "r1",
      status: "Pending",
    },
    {
      id: "i3",
      sender: "Mei Ren Tan",
      company: "Nira Pesisir Labs",
      subject: "Offer details for review",
      excerpt:
        "The offer summary is ready for your review. Please flag any questions about working arrangements by Friday.",
      received: "2026-12-09T12:00:00+08:00",
      suggestion:
        "Link the offer summary to the UX Researcher application. Its stage and tasks won’t change.",
      suggestedRecordId: "r4",
      status: "Pending",
    },
  ],
  events: [
    {
      id: "e1",
      recordId: "r1",
      title: "Portfolio interview",
      status: "Confirmed",
      company: "Sela Embun Studio",
      starts: `${demoDate}T10:30:00+08:00`,
      ends: `${demoDate}T11:15:00+08:00`,
      body: "Panel walkthrough of one product design case study, followed by questions.",
    },
    {
      id: "e2",
      recordId: "r3",
      title: "Technical screen",
      status: "Proposed",
      company: "Laman Pijar Analytics",
      starts: `${demoDate}T15:00:00+08:00`,
      ends: `${demoDate}T15:30:00+08:00`,
      body: "Tentative interview slot. The recruiter is waiting for a reply.",
    },
    {
      id: "e3",
      recordId: "r4",
      title: "Offer review",
      company: "Nira Pesisir Labs",
      starts: "2026-12-11T11:00:00+08:00",
      ends: "2026-12-11T11:30:00+08:00",
      body: "Personal reminder to review compensation and hybrid working terms.",
    },
    {
      id: "e4",
      recordId: "r5",
      title: "Case study review",
      company: "Teras Mendung Works",
      starts: "2026-12-15T14:00:00+08:00",
      ends: "2026-12-15T14:30:00+08:00",
      body: "Personal time block for tailoring a design systems case study.",
    },
  ],
};
