import React from "react";
import { Link } from "wouter";
import { Users, Zap, ArrowRight, Sparkles, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@workspace/replit-auth-web";
import { motion } from "framer-motion";
import { NeuralViralIcon } from "@/components/NeuralViralLogo";
import PageMeta from "@/components/PageMeta";
import JsonLd from "@/components/JsonLd";

const FAQ_ITEMS = [
  {
    question: "What is NeuralViral?",
    answer:
      "NeuralViral is an AI-powered content virality prediction platform. You upload an image, video, or paste a public URL and our ensemble of three state-of-the-art AI models — TRIBE v2, MiroFish, and AutoResearch — analyzes it and returns a NeuralViral Score predicting how likely the content is to go viral on social media before you publish it.",
  },
  {
    question: "How do the AI models work?",
    answer:
      "NeuralViral combines three complementary AI systems. TRIBE v2 (Meta FAIR's 980M-parameter multimodal model) encodes the neural activation patterns your content triggers in the human brain. MiroFish spawns a multi-agent social simulation network — a virtual swarm of AI agents — to measure organic share probability and audience sentiment. AutoResearch then runs an autonomous GPU optimization loop, iterating over your content to surface actionable improvements that boost virality.",
  },
  {
    question: "What pricing plans are available?",
    answer:
      "NeuralViral offers two plans. The Starter plan is free forever and includes 5 simulations per month, full NeuralViral Scores, brain-region encoding breakdowns, and basic swarm reactions. The Pro plan unlocks unlimited simulations, advanced AutoResearch variant generation, priority GPU processing, deep MiroFish audience archetypes, PDF report exports, and 24/7 priority support.",
  },
  {
    question: "Can NeuralViral publish content to social media?",
    answer:
      "Yes. Pro subscribers can connect their Postiz account in the Settings page to schedule and publish optimized content directly to TikTok, Instagram, YouTube, X/Twitter, and LinkedIn — all from within NeuralViral. This end-to-end workflow lets you predict, optimize, and publish without switching tools.",
  },
  {
    question: "What content types does NeuralViral support?",
    answer:
      "NeuralViral supports images (JPEG, PNG, WebP), short-form videos (MP4, MOV, WebM), and direct links to public social posts on TikTok, YouTube, Instagram, and X/Twitter. You can also provide a plain-text description of your content concept for early-stage ideation simulations.",
  },
  {
    question: "How does NeuralViral handle my data and privacy?",
    answer:
      "Uploaded content is processed securely over encrypted connections and stored temporarily only for the duration of the simulation. NeuralViral does not sell or share your content with third parties. You can delete any simulation result at any time from your Dashboard, which permanently removes the associated files from storage.",
  },
];

const softwareAppSchema = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "NeuralViral",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  description:
    "AI-powered content virality prediction platform. Upload images or videos and receive a NeuralViral Score powered by TRIBE v2 brain encoding, MiroFish swarm simulation, and AutoResearch optimization.",
  url: "https://neuralviral.replit.app/",
  offers: [
    {
      "@type": "Offer",
      name: "Starter",
      price: "0",
      priceCurrency: "USD",
      description: "5 free simulations per month, full NeuralViral Score, brain region encodings.",
    },
    {
      "@type": "Offer",
      name: "Pro",
      price: "49",
      priceCurrency: "USD",
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        billingDuration: "P1M",
      },
      description:
        "Unlimited simulations, advanced AutoResearch variants, priority GPU, deep MiroFish archetypes, PDF exports, 24/7 support.",
    },
  ],
};

const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ_ITEMS.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.answer,
    },
  })),
};

function FaqItem({ question, answer }: { question: string; answer: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <details
      className="border border-white/10 rounded-xl overflow-hidden bg-white/5 backdrop-blur-sm group"
      open={open}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
    >
      <summary className="flex items-center justify-between p-5 cursor-pointer list-none select-none hover:bg-white/5 transition-colors">
        <h3 className="text-white font-semibold text-base pr-4">{question}</h3>
        <ChevronDown
          className={`w-5 h-5 text-muted-foreground shrink-0 transition-transform duration-300 ${open ? "rotate-180" : ""}`}
        />
      </summary>
      <div className="px-5 pb-5 text-muted-foreground leading-relaxed text-sm">
        {answer}
      </div>
    </details>
  );
}

export default function Landing() {
  const { isAuthenticated, login } = useAuth();

  return (
    <>
      <PageMeta
        canonicalPath="/"
        description="NeuralViral uses ensemble AI to predict your content's viral potential before you publish. Upload images or videos and get a NeuralViral Score powered by TRIBE v2, MiroFish Swarm, and AutoResearch. Start free — no credit card required."
      />
      <JsonLd data={softwareAppSchema} />
      <JsonLd data={faqSchema} />

      <div className="flex-1 w-full relative overflow-hidden">
        <div className="absolute inset-0 z-0">
          <div
            className="absolute inset-0 bg-cover bg-center bg-no-repeat opacity-15 mix-blend-screen"
            style={{ backgroundImage: `url(${import.meta.env.BASE_URL}images/neural-bg.png)` }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-background/10 via-background/80 to-background" />
          <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)]" />
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-32 pb-24 relative z-10">
          <div className="text-center max-w-4xl mx-auto">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-primary mb-8"
            >
              <Sparkles className="w-4 h-4" />
              <span className="text-sm font-medium">Powered by Meta FAIR TRIBE v2</span>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.1 }}
              className="text-5xl md:text-7xl font-display font-extrabold tracking-tight mb-6"
            >
              Predict viral potential <br />
              <span className="text-gradient">before you publish.</span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.2 }}
              className="text-lg md:text-xl text-muted-foreground mb-10 max-w-2xl mx-auto leading-relaxed"
            >
              Upload your content and let our ensemble of 3 state-of-the-art AI models encode neural patterns,
              simulate social swarms, and optimize for virality.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.3 }}
              className="flex flex-col sm:flex-row items-center justify-center gap-4"
            >
              {isAuthenticated ? (
                <Link href="/dashboard" className="w-full sm:w-auto">
                  <Button
                    size="lg"
                    className="w-full sm:w-auto h-14 px-8 text-lg font-semibold rounded-xl bg-white text-black hover:bg-gray-200"
                  >
                    Go to Dashboard <ArrowRight className="ml-2 w-5 h-5" />
                  </Button>
                </Link>
              ) : (
                <Button
                  size="lg"
                  onClick={login}
                  className="w-full sm:w-auto h-14 px-8 text-lg font-semibold rounded-xl bg-white text-black hover:bg-gray-200"
                >
                  Start Free Trial <ArrowRight className="ml-2 w-5 h-5" />
                </Button>
              )}

              <Link href="/simulate?demo=true" className="w-full sm:w-auto">
                <Button
                  size="lg"
                  variant="outline"
                  className="w-full sm:w-auto h-14 px-8 text-lg font-semibold rounded-xl border-white/20 bg-white/5 hover:bg-white/10 text-white backdrop-blur-md"
                >
                  Run Live Demo
                </Button>
              </Link>
            </motion.div>

            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.5, delay: 0.4 }}
              className="mt-6 text-sm text-muted-foreground"
            >
              Get 5 free simulations per month. No credit card required.
            </motion.p>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.5 }}
            className="mt-32 grid grid-cols-1 md:grid-cols-3 gap-8"
          >
            <div className="bg-white/5 border border-white/10 rounded-2xl p-8 backdrop-blur-sm relative overflow-hidden group hover:border-primary/50 transition-colors">
              <div className="absolute top-0 right-0 w-32 h-32 bg-primary/10 rounded-full blur-3xl group-hover:bg-primary/20 transition-all" />
              <div className="mb-6">
                <NeuralViralIcon size={40} dark />
              </div>
              <h2 className="text-xl font-bold mb-3 text-white">TRIBE v2 Encoding</h2>
              <p className="text-muted-foreground">
                Meta FAIR's 980M-param multimodal model simulates human brain region activation in response to your
                content.
              </p>
            </div>

            <div className="bg-white/5 border border-white/10 rounded-2xl p-8 backdrop-blur-sm relative overflow-hidden group hover:border-accent/50 transition-colors">
              <div className="absolute top-0 right-0 w-32 h-32 bg-accent/10 rounded-full blur-3xl group-hover:bg-accent/20 transition-all" />
              <Users className="w-10 h-10 text-accent mb-6" />
              <h2 className="text-xl font-bold mb-3 text-white">MiroFish Swarm</h2>
              <p className="text-muted-foreground">
                Spawns a multi-agent social simulation network to measure true organic share probability and sentiment.
              </p>
            </div>

            <div className="bg-white/5 border border-white/10 rounded-2xl p-8 backdrop-blur-sm relative overflow-hidden group hover:border-blue-500/50 transition-colors">
              <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/10 rounded-full blur-3xl group-hover:bg-blue-500/20 transition-all" />
              <Zap className="w-10 h-10 text-blue-400 mb-6" />
              <h2 className="text-xl font-bold mb-3 text-white">AutoResearch</h2>
              <p className="text-muted-foreground">
                Autonomous GPU optimization loop that iterates over your content to generate actionable,
                virality-boosting improvements.
              </p>
            </div>
          </motion.div>

          <motion.section
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.7 }}
            className="mt-28"
            aria-labelledby="what-is-neuralviral"
          >
            <div className="max-w-3xl mx-auto text-center mb-12">
              <h2 id="what-is-neuralviral" className="text-3xl md:text-4xl font-display font-extrabold text-white mb-5">
                What is NeuralViral?
              </h2>
              <p className="text-muted-foreground text-lg leading-relaxed">
                NeuralViral is an AI-powered content virality prediction platform that analyzes images and videos before
                you post them, returning a single NeuralViral Score (0–100) that quantifies viral potential.
              </p>
              <p className="text-muted-foreground text-lg leading-relaxed mt-4">
                It works by running your content through three complementary AI systems in parallel: TRIBE v2 maps how
                your content activates different brain regions; MiroFish simulates how a social audience would react and
                share it; and AutoResearch iterates to suggest concrete edits that increase your score. The result is a
                data-driven, neuroscience-grounded prediction you can act on before publishing to any social platform.
              </p>
            </div>
          </motion.section>

          <motion.section
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.8 }}
            className="mt-16 max-w-3xl mx-auto"
            aria-labelledby="faq-heading"
          >
            <h2
              id="faq-heading"
              className="text-2xl md:text-3xl font-display font-extrabold text-white mb-8 text-center"
            >
              Frequently Asked Questions
            </h2>
            <div className="space-y-3">
              {FAQ_ITEMS.map((item) => (
                <FaqItem key={item.question} question={item.question} answer={item.answer} />
              ))}
            </div>
          </motion.section>
        </div>
      </div>
    </>
  );
}
