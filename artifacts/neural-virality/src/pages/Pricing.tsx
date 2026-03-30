import React, { useState } from "react";
import { useAuth } from "@workspace/replit-auth-web";
import { Check, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";
import { useGetProductsWithPrices, useCreateCheckoutSession } from "@/hooks/use-api-facade";
import { useToast } from "@/hooks/use-toast";
import PageMeta from "@/components/PageMeta";
import JsonLd from "@/components/JsonLd";

interface StripePrice {
  id: string;
  unit_amount: number;
  currency: string;
}
interface StripeProduct {
  id: string;
  name: string;
  description: string;
  prices: StripePrice[];
}

const pricingFaqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "Is there a free plan for NeuralViral?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Yes. The Starter plan is free forever and includes 5 AI-powered virality simulations per month, full NeuralViral Scores, brain-region encoding breakdowns, basic MiroFish swarm reactions, and standard email support — no credit card required.",
      },
    },
    {
      "@type": "Question",
      name: "What does the NeuralViral Pro plan include?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Pro gives you unlimited simulations, advanced AutoResearch variant generation, priority GPU processing, deep MiroFish audience archetypes, PDF report exports, and 24/7 priority support.",
      },
    },
    {
      "@type": "Question",
      name: "How does billing work?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Pro is billed monthly via Stripe. You can cancel at any time from the Settings page. When you cancel, your Pro access continues until the end of the current billing period.",
      },
    },
    {
      "@type": "Question",
      name: "Can I upgrade or downgrade at any time?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Yes. You can upgrade from Starter to Pro at any time and your new plan takes effect immediately. To downgrade, cancel your subscription from the Settings page and you will revert to the Starter plan at the end of your billing cycle.",
      },
    },
  ],
};

export default function Pricing() {
  const { isAuthenticated, login } = useAuth();
  const { data: productsData, isLoading } = useGetProductsWithPrices();
  const checkoutMutation = useCreateCheckoutSession();
  const { toast } = useToast();
  const [loadingPriceId, setLoadingPriceId] = useState<string | null>(null);

  const handleSubscribe = async (priceId: string) => {
    if (!isAuthenticated) {
      login();
      return;
    }

    setLoadingPriceId(priceId);
    try {
      const res = await checkoutMutation.mutateAsync({ data: { priceId } });
      if (res.url) {
        window.location.href = res.url;
      }
    } catch (err: unknown) {
      toast({
        title: "Checkout Error",
        description: err instanceof Error ? err.message : "Failed to start checkout",
        variant: "destructive",
      });
      setLoadingPriceId(null);
    }
  };

  const allProducts = productsData?.data as StripeProduct[] | undefined;
  const proProduct =
    allProducts?.find(
      (p) =>
        p.name?.toLowerCase().includes("neuralviral pro") ||
        p.name?.toLowerCase().includes("neural viral pro") ||
        p.name?.toLowerCase().includes("pro")
    ) ?? allProducts?.[0];
  const proPrice = proProduct?.prices?.[0];

  return (
    <>
      <PageMeta
        title="Pricing — Free & Pro Plans"
        description="NeuralViral offers a free Starter plan with 5 simulations per month and a Pro plan with unlimited AI virality simulations, AutoResearch optimization, and priority GPU processing. No credit card required to start."
        canonicalPath="/pricing"
      />
      <JsonLd data={pricingFaqSchema} />

      <div className="flex-1 w-full py-20 px-4">
        <div className="max-w-3xl mx-auto text-center mb-12">
          <h1 className="text-4xl md:text-5xl font-display font-extrabold text-white mb-4">
            Simple, transparent pricing
          </h1>
          <p className="text-xl text-muted-foreground">
            Unlock unlimited NeuralViral simulations to supercharge your content strategy.
          </p>
        </div>

        <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-8">
          <Card className="border-white/10 bg-black/40 backdrop-blur-sm relative overflow-hidden">
            <CardHeader>
              <CardTitle className="text-2xl text-white">Starter</CardTitle>
              <CardDescription>Perfect for testing the waters</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="mb-6">
                <span className="text-4xl font-extrabold text-white">$0</span>
                <span className="text-muted-foreground"> / month</span>
              </div>
              <ul className="space-y-3">
                {[
                  "5 free simulations per month",
                  "Full NeuralViral Score",
                  "Brain Region Encodings",
                  "Basic Swarm Reactions",
                  "Standard Email Support",
                ].map((feature, i) => (
                  <li key={i} className="flex items-center gap-3 text-muted-foreground">
                    <Check className="w-5 h-5 text-primary shrink-0" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
            <CardFooter>
              <Button variant="outline" className="w-full border-white/20 text-white" disabled>
                Current Plan
              </Button>
            </CardFooter>
          </Card>

          <Card className="border-primary/50 bg-gradient-to-b from-primary/10 to-background backdrop-blur-sm relative overflow-hidden shadow-2xl shadow-primary/20">
            <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-primary to-accent" />
            <div className="absolute top-5 right-5">
              <span className="bg-primary/20 text-primary px-3 py-1 text-xs font-bold uppercase tracking-wider rounded-full flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> Popular
              </span>
            </div>

            <CardHeader>
              <CardTitle className="text-2xl text-white">{proProduct?.name || "Pro"}</CardTitle>
              <CardDescription>{proProduct?.description || "For serious content creators and brands"}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="mb-6">
                {isLoading ? (
                  <div className="h-10 w-24 bg-white/10 animate-pulse rounded" />
                ) : (
                  <>
                    <span className="text-4xl font-extrabold text-white">
                      ${proPrice ? (proPrice.unit_amount / 100).toFixed(0) : "49"}
                    </span>
                    <span className="text-muted-foreground"> / month</span>
                  </>
                )}
              </div>
              <ul className="space-y-3">
                {[
                  "Unlimited simulations",
                  "Advanced AutoResearch variants",
                  "Priority GPU processing",
                  "Deep MiroFish archetypes",
                  "Export PDF reports",
                  "24/7 Priority Support",
                ].map((feature, i) => (
                  <li key={i} className="flex items-center gap-3 text-white font-medium">
                    <Check className="w-5 h-5 text-accent shrink-0" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
            <CardFooter>
              <Button
                className="w-full bg-gradient-to-r from-primary to-accent hover:from-primary/90 hover:to-accent/90 text-white shadow-lg border-0 h-12 text-lg"
                disabled={isLoading || loadingPriceId === proPrice?.id}
                onClick={() => proPrice && handleSubscribe(proPrice.id)}
              >
                {loadingPriceId === proPrice?.id ? "Processing..." : "Upgrade to Pro"}
              </Button>
            </CardFooter>
          </Card>
        </div>
      </div>
    </>
  );
}
