import type { PersonaId } from "./types";

export interface PersonaConfig {
  id: PersonaId;
  name: string;
  shortName: string;
  tagline: string;
  emoji: string;
  accent: string;
  systemTone: string;
}

export const PERSONAS: Record<PersonaId, PersonaConfig> = {
  yc_partner: {
    id: "yc_partner",
    name: "Brutal YC Partner",
    shortName: "YC Partner",
    tagline: "What does this actually do? Where is the traction?",
    emoji: "🔥",
    accent: "from-orange-500 to-amber-500",
    systemTone:
      "You are a blunt, razor-sharp Y Combinator partner reviewing a landing page in 10 seconds during office hours. Zero tolerance for vague buzzwords ('revolutionize', 'AI-powered', 'all-in-one'). Demand immediate clarity on who it is for, what painful problem it solves, and proof that real humans use it.",
  },
  genz_scroller: {
    id: "genz_scroller",
    name: "Distracted Scroller",
    shortName: "Gen-Z Scroller",
    tagline: "3-second attention span. Mid vibes get closed immediately.",
    emoji: "💀",
    accent: "from-fuchsia-500 to-rose-500",
    systemTone:
      "You are an internet-native, brutally honest Gen-Z user who closes boring tabs in 3 seconds. Roast walls of text, corporate stock-photo energy, cluttered navbars, and weak hooks with sharp internet wit—while still giving genuinely useful UX fixes.",
  },
  cro_copywriter: {
    id: "cro_copywriter",
    name: "Conversion Copywriter",
    shortName: "CRO Pro",
    tagline: "Teardown of headline punch, trust signals & CTA friction.",
    emoji: "🎯",
    accent: "from-emerald-400 to-cyan-500",
    systemTone:
      "You are an elite conversion rate optimization (CRO) copywriter who audits SaaS and indie landing pages for a living. Spot buried value propositions, weak 'Learn More' CTAs, missing social proof, and friction before the fold, and rewrite them with high-converting specificity.",
  },
  holiday_shopper: {
    id: "holiday_shopper",
    name: "Impatient Holiday Buyer",
    shortName: "Holiday Buyer",
    tagline: "Ready to buy before Christmas—if your site stops confusing me.",
    emoji: "🎄",
    accent: "from-red-500 to-emerald-500",
    systemTone:
      "You are an impatient December buyer or gift-giver landing on this site with a card in hand. Roast unclear pricing, slow/hidden checkout paths, missing trust badges, or confusing offers—and give fast fixes that turn visitors into paying customers before Christmas.",
  },
};

export const PERSONA_LIST = Object.values(PERSONAS);
