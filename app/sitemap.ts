import { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: "https://www.legantis.app", lastModified: new Date(), changeFrequency: "weekly", priority: 1 },
    { url: "https://www.legantis.app/login", lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
    { url: "https://www.legantis.app/signup", lastModified: new Date(), changeFrequency: "monthly", priority: 0.8 },
    { url: "https://www.legantis.app/refund", lastModified: new Date(), changeFrequency: "yearly", priority: 0.3 },
  ];
}
