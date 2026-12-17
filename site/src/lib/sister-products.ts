/**
 * Our other products, for the About page. Copied from the shared catalog
 * (general/crosslinks/products.yaml): every product except botpasses whose `about_exclude`
 * does not name botpasses, with its name, homepage and blurb as written there.
 * When the catalog changes, copy the change here.
 */
export type SisterProduct = { name: string; url: string; blurb: string };

export const SISTER_PRODUCTS: readonly SisterProduct[] = [
  {
    name: "Adwave",
    url: "https://adwave.com",
    blurb:
      "Adwave makes ads from your website and runs them on streaming TV, Google, YouTube, Facebook and Instagram from one daily budget.",
  },
  {
    name: "Wavemaker",
    url: "https://wavemaker.io",
    blurb:
      "Wavemaker is a creative studio in one agent. Describe the ad, film, music video or campaign you want, and it writes, designs, shoots, scores and edits the work with you.",
  },
  {
    name: "Waveform",
    url: "https://getwaveform.com",
    blurb: "Waveform designs each landing page or website from your brief, not a template. Edit in chat, then publish or download.",
  },
  {
    name: "Wavefront",
    url: "https://getwavefront.com",
    blurb:
      "Wavefront is an AI content platform that checks each claim against the page it cites and, by default, waits for your team's approval before anything publishes.",
  },
  {
    name: "Riptide",
    url: "https://riptideads.com",
    blurb:
      "Riptide is an ad server, SSP and DSP on one platform. Publishers, agencies and ad networks run direct campaigns, deals and open demand in one auction.",
  },
  {
    name: "Vidiyo",
    url: "https://vidiyo.com",
    blurb:
      "Upload your videos and Vidiyo runs them as a free 24/7 channel in the Vidiyo apps on Roku (US), Fire TV, Android TV and Apple TV, plus web and mobile.",
  },
  {
    name: "Splatchat",
    url: "https://splatchat.com",
    blurb: "Splatchat is a video-call app where the person on the other end is an AI character with a 3D face, a voice and a personality.",
  },
  {
    name: "films.io",
    url: "https://films.io",
    blurb: "films.io is a curated cinema catalog with trailers, a plain verdict, and where to stream, rent or buy each film.",
  },
  {
    name: "game.day",
    url: "https://game.day",
    blurb: "game.day gives youth sports parents game video reports and before-the-game numbers, plus a free family schedule.",
  },
  {
    name: "Manycast",
    url: "https://manycast.ai",
    blurb:
      "Manycast lets you create AI characters with a face, a past and a life of their own. They remember their story, look the same in every photo and keep posting on their own blog.",
  },
  {
    name: "Gatherd",
    url: "https://gatherd.com",
    blurb: "Gatherd is a daily edition of finds from independent publications, with a link to each one.",
  },
  {
    name: "naffis.com",
    url: "https://naffis.com",
    blurb: "naffis.com is David Naffis's personal site, with essays on building products.",
  },
];
