import React from "react";
import { Helmet } from "react-helmet-async";

const SITE_NAME = "NeuralViral";
const DEFAULT_OG_IMAGE = "/opengraph.jpg";
const SITE_URL = "https://neuralviral.replit.app";

interface PageMetaProps {
  title?: string;
  description?: string;
  canonicalPath?: string;
  image?: string;
  noindex?: boolean;
  type?: "website" | "article";
}

export default function PageMeta({
  title,
  description = "NeuralViral uses ensemble AI models to predict your content's viral potential before you publish — powered by Meta FAIR TRIBE v2, MiroFish Swarm simulation, and AutoResearch optimization.",
  canonicalPath = "/",
  image = DEFAULT_OG_IMAGE,
  noindex = false,
  type = "website",
}: PageMetaProps) {
  const fullTitle = title ? `${title} — ${SITE_NAME}` : `${SITE_NAME} — Predict Viral Potential Before You Publish`;
  const canonicalUrl = `${SITE_URL}${canonicalPath}`;
  const absoluteImage = image.startsWith("http") ? image : `${SITE_URL}${image}`;

  return (
    <Helmet>
      <title>{fullTitle}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={canonicalUrl} />
      {noindex && <meta name="robots" content="noindex, follow" />}

      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={description} />
      <meta property="og:image" content={absoluteImage} />
      <meta property="og:url" content={canonicalUrl} />
      <meta property="og:type" content={type} />
      <meta property="og:site_name" content={SITE_NAME} />

      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={absoluteImage} />
    </Helmet>
  );
}
