/**
 * Jaipur Bus Live – Centralized SEO Metadata & Structured Data Manager
 * 
 * Ensures every route and page has:
 * - Unique, high-relevance title and meta description
 * - Exact canonical production URL (https://jaipur-bus-live.web.app)
 * - Open Graph and Twitter Card tags
 * - Schema.org structured data (WebSite, BreadcrumbList, TouristAttraction, FAQPage)
 * - Zero conflicting or duplicate tags
 */

export const PRODUCTION_ORIGIN = "https://jaipur-bus-live.web.app";

export const SEO_DATA = {
  home: {
    title: "Jaipur Bus Live – Live Bus Tracking, Routes & Jaipur Metro Guide",
    description: "Explore Jaipur with Jaipur Bus Live. Check JCTSL bus tracking, Jaipur bus routes, nearby stops, Jaipur Metro information and tourist travel guides.",
    keywords: "Jaipur Bus Live, Jaipur live bus tracking, Jaipur city bus, JCTSL bus tracking, Jaipur bus routes, Jaipur Metro Guide, Jaipur public transport, Jaipur travel guide",
    canonical: `${PRODUCTION_ORIGIN}/`,
    ogType: "website",
    ogImage: `${PRODUCTION_ORIGIN}/jaipur-bus-live-logo.webp`,
    ogImageAlt: "Jaipur Bus Live – Live Bus Tracking & Jaipur Metro Guide",
  },
  busTracking: {
    title: "Jaipur Live Bus Tracking – JCTSL Bus Location & Updates",
    description: "Track Jaipur city buses with Jaipur Bus Live. Explore available JCTSL bus locations, route information and public transport updates.",
    keywords: "Jaipur live bus tracking, JCTSL live bus, Jaipur city bus location, Jaipur bus tracking, live buses Jaipur",
    canonical: `${PRODUCTION_ORIGIN}/jctsl-live-bus-tracking/`,
    ogType: "website",
    ogImage: `${PRODUCTION_ORIGIN}/jaipur-bus-live-logo.webp`,
    ogImageAlt: "Jaipur Live Bus Tracking – Real-Time JCTSL Bus Map",
  },
  busRoutes: {
    title: "Jaipur Bus Routes – JCTSL Routes, Stops & Travel Information",
    description: "Explore Jaipur bus routes, route numbers, stops and available public transport information. Plan your journey around Jaipur with Jaipur Bus Live.",
    keywords: "Jaipur bus routes, JCTSL routes, Jaipur bus stops, Jaipur city bus route, Jaipur bus route map",
    canonical: `${PRODUCTION_ORIGIN}/jaipur-bus-routes/`,
    ogType: "website",
    ogImage: `${PRODUCTION_ORIGIN}/jaipur-bus-live-logo.webp`,
    ogImageAlt: "Jaipur Bus Routes, Stops & Travel Information",
  },
  metro: {
    title: "Jaipur Metro Guide – Stations, Routes & Travel Information",
    description: "Explore Jaipur Metro stations, route information and travel guidance. Find useful Jaipur Metro information with Jaipur Bus Live.",
    keywords: "Jaipur Metro, Jaipur Metro stations, Jaipur Metro route, Jaipur Metro guide, Jaipur metro travel",
    canonical: `${PRODUCTION_ORIGIN}/metro`,
    ogType: "website",
    ogImage: `${PRODUCTION_ORIGIN}/assets/metro/jaipur-metro-guide-hero.webp`,
    ogImageAlt: "Jaipur Metro Pink Line Route Map & Travel Guide",
  },
  explore: {
    title: "Explore Jaipur – Tourist Places, Travel Guide & City Attractions",
    description: "Discover Jaipur's famous tourist attractions, heritage sites, local food, shopping markets and travel guides. Plan your Pink City visit with Jaipur Bus Live.",
    keywords: "Explore Jaipur, Jaipur tourist places, places to visit in Jaipur, Jaipur travel guide, Pink City Jaipur, Jaipur sightseeing",
    canonical: `${PRODUCTION_ORIGIN}/explore-jaipur`,
    ogType: "website",
    ogImage: `${PRODUCTION_ORIGIN}/assets/hero/hero-bus-hawa-mahal.svg`,
    ogImageAlt: "Explore Jaipur Tourist Places, Guides & Attractions",
  },
  foodShopping: {
    title: "Jaipur Food & Shopping Guide – Markets, Street Food & Local Culture",
    description: "Discover Jaipur's local food, traditional Rajasthani cuisine and popular shopping markets including Johari Bazaar, Bapu Bazaar and Tripolia Bazaar.",
    keywords: "Jaipur food, Jaipur shopping, Johari Bazaar, Bapu Bazaar, Tripolia Bazaar, Rajasthani cuisine, Jaipur street food",
    canonical: `${PRODUCTION_ORIGIN}/explore-jaipur`,
    ogType: "article",
    ogImage: `${PRODUCTION_ORIGIN}/assets/hero/hero-bus-hawa-mahal.svg`,
    ogImageAlt: "Jaipur Food & Shopping Guide",
  },
  travelGuides: {
    "one-day": {
      title: "One Day Jaipur Travel Guide – 1-Day Pink City Itinerary",
      description: "Plan your one day in Jaipur with our practical itinerary. Explore Hawa Mahal, City Palace, Jantar Mantar and local walled city markets.",
      canonical: `${PRODUCTION_ORIGIN}/explore-jaipur`,
    },
    "two-days": {
      title: "Two Day Jaipur Travel Guide – 2-Day Sightseeing Itinerary",
      description: "Discover Jaipur in two days. Day 1 historic walled city palaces and Day 2 Amer Fort, hill views, museums and gardens.",
      canonical: `${PRODUCTION_ORIGIN}/explore-jaipur`,
    },
    "heritage-tour": {
      title: "Jaipur Heritage Tour – UNESCO Historic Architecture & Landmarks",
      description: "Experience Jaipur's royal heritage on a self-guided tour covering iconic palace architecture, astronomical observatories and historic city gates.",
      canonical: `${PRODUCTION_ORIGIN}/explore-jaipur`,
    },
    "family-guide": {
      title: "Jaipur Family Travel Guide – Kid-Friendly Sightseeing & Tips",
      description: "Travel Jaipur with family. Enjoy flexible sightseeing, open parks like Central Park, museum visits, and comfortable travel advice.",
      canonical: `${PRODUCTION_ORIGIN}/explore-jaipur`,
    },
    "shopping-guide": {
      title: "Jaipur Shopping Guide – Famous Bazaars, Handicrafts & Jewelry",
      description: "Explore Jaipur's famous shopping markets: Johari Bazaar for jewelry, Bapu Bazaar for textiles and mojris, and Tripolia Bazaar for crafts.",
      canonical: `${PRODUCTION_ORIGIN}/explore-jaipur`,
    },
    "connectivity": {
      title: "Jaipur Public Transport Guide – City Buses, Metro & Getting Around",
      description: "Navigate Jaipur easily using public transport. Practical guide to JCTSL city bus routes, Jaipur Metro stations, fares and connections.",
      canonical: `${PRODUCTION_ORIGIN}/explore-jaipur`,
    },
  },
  attractions: {
    "hawa-mahal": {
      title: "Hawa Mahal Jaipur – History, Visitor Guide & How to Reach",
      description: "Discover Hawa Mahal in Jaipur. Explore its history, architecture, visitor information and available public transport guidance.",
    },
    "amer-fort": {
      title: "Amer Fort Jaipur – History, Attractions & Travel Guide",
      description: "Plan your visit to Amer Fort, Jaipur. Discover its history, architecture, important attractions and travel information.",
    },
    "city-palace": {
      title: "City Palace Jaipur – History, Museum & Visitor Guide",
      description: "Explore Jaipur City Palace, its royal heritage, architecture, museum information and visitor guidance.",
    },
    "jantar-mantar": {
      title: "Jantar Mantar Jaipur – UNESCO Heritage Site & Travel Guide",
      description: "Discover Jantar Mantar Jaipur, its historic astronomical instruments, heritage and visitor information.",
    },
    "jal-mahal": {
      title: "Jal Mahal Jaipur – Lake Palace, Location & Travel Guide",
      description: "Explore Jal Mahal in Jaipur. Learn about its architecture, lake setting, location and visitor guidance.",
    },
    "nahargarh-fort": {
      title: "Nahargarh Fort Jaipur – History, Views & Visitor Guide",
      description: "Discover Nahargarh Fort, its history, architecture and panoramic views of Jaipur with useful travel information.",
    },
    "albert-hall-museum": {
      title: "Albert Hall Museum Jaipur – History & Visitor Information",
      description: "Explore Albert Hall Museum in Jaipur, its architecture, collections, history and visitor guidance.",
    },
    "patrika-gate": {
      title: "Patrika Gate Jaipur – Architecture, Photos & Travel Guide",
      description: "Discover Patrika Gate Jaipur, its colorful architecture, location and useful visitor information.",
    },
    "central-park": {
      title: "Central Park Jaipur – Location, Attractions & Visitor Guide",
      description: "Explore Central Park Jaipur with information about its green spaces, location and visitor guidance.",
    },
  },
  emergency: {
    title: "Jaipur Emergency Helplines & SOS Contacts | Jaipur Bus Live",
    description: "Emergency contact numbers for police, ambulance, fire, disaster management and tourist assistance in Jaipur, Rajasthan.",
    keywords: "Jaipur emergency numbers, Jaipur police helpline, Jaipur ambulance, tourist helpline Jaipur",
    canonical: `${PRODUCTION_ORIGIN}/emergency`,
    ogType: "website",
    ogImage: `${PRODUCTION_ORIGIN}/jaipur-bus-live-logo.webp`,
    ogImageAlt: "Jaipur Emergency & SOS Contacts",
  },
  support: {
    title: "Support Jaipur Bus Live | Independent Jaipur Public Transport Tool",
    description: "Learn how to support Jaipur Bus Live, an independent public transit tracking and guide tool for Jaipur, Rajasthan.",
    keywords: "Support Jaipur Bus Live, JBL feedback, Jaipur transit support",
    canonical: `${PRODUCTION_ORIGIN}/support`,
    ogType: "website",
    ogImage: `${PRODUCTION_ORIGIN}/jaipur-bus-live-logo.webp`,
    ogImageAlt: "Support Jaipur Bus Live",
  },
};

/**
 * Updates or creates a <meta> or <link> element
 */
function updateTag(selector, attribute, value) {
  if (typeof document === "undefined") return;
  let element = document.querySelector(selector);
  if (!element) {
    if (selector.startsWith('meta[name="')) {
      element = document.createElement("meta");
      element.setAttribute("name", selector.slice(11, -2));
      document.head.appendChild(element);
    } else if (selector.startsWith('meta[property="')) {
      element = document.createElement("meta");
      element.setAttribute("property", selector.slice(15, -2));
      document.head.appendChild(element);
    } else if (selector.startsWith('link[rel="')) {
      element = document.createElement("link");
      element.setAttribute("rel", selector.slice(10, -2));
      document.head.appendChild(element);
    }
  }
  if (element) {
    element.setAttribute(attribute, value);
  }
}

/**
 * Injects or updates a JSON-LD structured data script
 */
export function injectJsonLd(id, data) {
  if (typeof document === "undefined") return;
  let script = document.getElementById(id);
  if (!data) {
    if (script && script.parentNode) {
      script.parentNode.removeChild(script);
    }
    return;
  }
  if (!script) {
    script = document.createElement("script");
    script.id = id;
    script.type = "application/ld+json";
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data);
}

/**
 * Removes a JSON-LD structured data script if present
 */
export function removeJsonLd(id) {
  if (typeof document === "undefined") return;
  const script = document.getElementById(id);
  if (script && script.parentNode) {
    script.parentNode.removeChild(script);
  }
}

/**
 * Applies complete SEO metadata for a designated page or view
 */
export function applySeoMetadata({
  title,
  description,
  keywords,
  canonical,
  ogType = "website",
  ogImage = `${PRODUCTION_ORIGIN}/jaipur-bus-live-logo.webp`,
  ogImageAlt = "Jaipur Bus Live",
  structuredData = null,
}) {
  if (typeof document === "undefined") return;

  // Title
  if (title) document.title = title;

  // Standard Meta
  if (description) updateTag('meta[name="description"]', "content", description);
  if (keywords) updateTag('meta[name="keywords"]', "content", keywords);
  updateTag('meta[name="robots"]', "content", "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1");
  updateTag('meta[name="googlebot"]', "content", "index, follow");

  // Canonical
  if (canonical) updateTag('link[rel="canonical"]', "href", canonical);

  // Open Graph
  updateTag('meta[property="og:type"]', "content", ogType);
  updateTag('meta[property="og:site_name"]', "content", "Jaipur Bus Live");
  updateTag('meta[property="og:locale"]', "content", "en_IN");
  if (title) updateTag('meta[property="og:title"]', "content", title);
  if (description) updateTag('meta[property="og:description"]', "content", description);
  if (canonical) updateTag('meta[property="og:url"]', "content", canonical);
  if (ogImage) updateTag('meta[property="og:image"]', "content", ogImage);
  if (ogImageAlt) updateTag('meta[property="og:image:alt"]', "content", ogImageAlt);

  // Twitter
  const cardType = ogImage && ogImage.includes("hero") ? "summary_large_image" : "summary";
  updateTag('meta[name="twitter:card"]', "content", cardType);
  if (title) updateTag('meta[name="twitter:title"]', "content", title);
  if (description) updateTag('meta[name="twitter:description"]', "content", description);
  if (ogImage) updateTag('meta[name="twitter:image"]', "content", ogImage);
  if (ogImageAlt) updateTag('meta[name="twitter:image:alt"]', "content", ogImageAlt);

  // Structured Data
  if (structuredData) {
    if (structuredData.breadcrumbs) {
      injectJsonLd("seo-schema-breadcrumbs", structuredData.breadcrumbs);
    } else {
      removeJsonLd("seo-schema-breadcrumbs");
    }

    if (structuredData.attraction) {
      injectJsonLd("seo-schema-attraction", structuredData.attraction);
    } else {
      removeJsonLd("seo-schema-attraction");
    }

    if (structuredData.faq) {
      injectJsonLd("seo-schema-faq", structuredData.faq);
    } else {
      removeJsonLd("seo-schema-faq");
    }
  } else {
    removeJsonLd("seo-schema-breadcrumbs");
    removeJsonLd("seo-schema-attraction");
    removeJsonLd("seo-schema-faq");
  }
}
