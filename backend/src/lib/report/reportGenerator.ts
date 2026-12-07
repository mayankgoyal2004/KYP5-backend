import fs from "fs/promises";
import path from "path";
import Handlebars from "handlebars";
import puppeteer from "puppeteer";
import {
  calculateAssessmentResult,
  saveAssessmentResult,
} from "../assessment/assessmentEngine.js";

type Browser = Awaited<ReturnType<typeof puppeteer.launch>>;

// Caches to optimize performance and prevent redundant file I/O
let compiledTemplate: Handlebars.TemplateDelegate | null = null;
let reportCss: string = "";
const imageCache: Record<string, string> = {};
let chartJsScript: string = "";
let chartDataLabelsScript: string = "";

// Shared singleton Puppeteer browser instance for high-throughput PDF generation
let sharedBrowser: Browser | null = null;
let browserLaunchPromise: Promise<Browser> | null = null;

async function getBrowserInstance(): Promise<Browser> {
  if (sharedBrowser && sharedBrowser.connected) {
    return sharedBrowser;
  }

  if (browserLaunchPromise) {
    return browserLaunchPromise;
  }

  browserLaunchPromise = puppeteer
    .launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--no-first-run",
      ],
    })
    .then((browser: Browser) => {
      sharedBrowser = browser;
      browser.on("disconnected", () => {
        if (sharedBrowser === browser) {
          sharedBrowser = null;
        }
      });
      return browser;
    })
    .finally(() => {
      browserLaunchPromise = null;
    });

  return browserLaunchPromise;
}

export async function closeBrowserInstance(): Promise<void> {
  if (sharedBrowser) {
    const browserToClose = sharedBrowser;
    sharedBrowser = null;
    try {
      await browserToClose.close();
    } catch {
      // Ignore close errors during shutdown
    }
  }
}

function asList(value: any) {
  return Array.isArray(value) ? value : [];
}

function jsonText(value: any) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

Handlebars.registerHelper("list", asList);
Handlebars.registerHelper("jsonText", jsonText);
Handlebars.registerHelper(
  "percent",
  (value: any) => `${Number(value || 0).toFixed(2)}%`,
);
Handlebars.registerHelper("eq", function (this: any, a: any, b: any, options: any) {
  return a === b ? options.fn(this) : options.inverse(this);
});

const svgCache: Record<string, string> = {};

/**
 * Loads a static SVG from the local public/report-assets/svg directory and base64 encodes it.
 */
async function getBase64Svg(filename: string): Promise<string> {
  if (svgCache[filename]) return svgCache[filename];
  try {
    const filePath = path.join(
      process.cwd(),
      "public",
      "report-assets",
      "svg",
      filename,
    );
    const data = await fs.readFile(filePath);
    const base64 = `data:image/svg+xml;base64,${data.toString("base64")}`;
    svgCache[filename] = base64;
    return base64;
  } catch (err) {
    console.error(`[Report Generator] Failed to load SVG ${filename}:`, err);
    return "";
  }
}

function pickSvgFilename(label: string): string {
  const lower = (label || "").toLowerCase();
  if (lower.includes("dent")) return "dental.svg";
  if (lower.includes("bio") || lower.includes("genet") || lower.includes("dna")) return "dna.svg";
  if (lower.includes("med") || lower.includes("health") || lower.includes("clin") || lower.includes("pcb")) return "health.svg";
  if (lower.includes("eng") || lower.includes("soft") || lower.includes("tech") || lower.includes("stat") || lower.includes("pcm") || lower.includes("code")) return "code.svg";
  if (lower.includes("bank") || lower.includes("account") || lower.includes("finan") || lower.includes("comm") || lower.includes("analyt")) return "finance.svg";
  if (lower.includes("teach") || lower.includes("manage") || lower.includes("design") || lower.includes("art") || lower.includes("human") || lower.includes("people")) return "people.svg";
  return "compass.svg";
}

/**
 * Loads a static image from the local public assets directory and base64 encodes it.
 * This is 100% reliable in Puppeteer as it completely bypasses local file system security restrictions.
 */
async function getBase64Image(filename: string): Promise<string> {
  if (imageCache[filename]) return imageCache[filename];
  try {
    const filePath = path.join(
      process.cwd(),
      "public",
      "report-assets",
      "images",
      filename,
    );
    const data = await fs.readFile(filePath);
    const ext = path.extname(filename).replace(".", "");
    const base64 = `data:image/${ext};base64,${data.toString("base64")}`;
    imageCache[filename] = base64;
    return base64;
  } catch (err) {
    console.error(
      `[Report Generator] Failed to load image ${filename} for base64 encoding:`,
      err,
    );
    return "";
  }
}

/**
 * Loads the local Chart.js library contents for inlining.
 */
async function getJsLibrary(filename: string): Promise<string> {
  try {
    const filePath = path.join(
      process.cwd(),
      "public",
      "report-assets",
      "js",
      filename,
    );
    return await fs.readFile(filePath, "utf-8");
  } catch (err) {
    console.error(
      `[Report Generator] Failed to read JS library ${filename}:`,
      err,
    );
    return "";
  }
}

/**
 * Loads and appends print layout tweaks to the standard CSS.
 */
async function getReportCss(): Promise<string> {
  try {
    const cssPath = path.join(
      process.cwd(),
      "public",
      "report-assets",
      "css",
      "style.css",
    );
    let css = await fs.readFile(cssPath, "utf-8");

    // Add print styles to ensure A4 page breaks are exact and colors are preserved
    css += `
      .dynamic-stream-page {
        width: 210mm;
        min-height: 297mm;
        background: #fff;
        margin: auto;
        margin-bottom: 40px;
        position: relative;
        box-shadow: 0 10px 40px rgba(0, 0, 0, 0.08);
      }
      .dynamic-stream-footer {
        position: absolute;
        bottom: 25px;
        left: 40px;
        width: 120px;
      }
      @media print {
        body {
          padding: 0 !important;
          margin: 0 !important;
          background: #eef2f7 !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        .report-page:not(.dynamic-stream-page) {
          margin: 0 !important;
          box-shadow: none !important;
          page-break-after: always !important;
          page-break-inside: avoid !important;
          width: 210mm !important;
          height: 297mm !important;
        }
        .dynamic-stream-page {
          margin: 0 !important;
          box-shadow: none !important;
          width: 210mm !important;
          height: auto !important;
          min-height: 297mm !important;
          page-break-after: always !important;
          page-break-inside: auto !important;
          position: relative !important;
        }
        .dynamic-stream-footer {
          position: absolute;
          bottom: 25px;
          left: 40px;
          width: 120px;
        }
        @page {
          size: A4 portrait;
          margin: 0 !important;
        }
      }
    `;

    reportCss = css;
    return reportCss;
  } catch (err) {
    console.error("[Report Generator] Failed to read report CSS file:", err);
    return "";
  }
}

/**
 * Formats date into standard Indian locale format.
 */
function formatDate(value: Date | string | null | undefined) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-IN");
}

export async function generateAssessmentReport(
  prismaClient: any,
  attemptId: string,
) {
  const attempt = await prismaClient.testAttempt.findUnique({
    where: { id: attemptId },
    include: {
      user: {
        include: {
          institution: true,
        },
      },
      test: {
        include: {
          reportTemplate: true,
        },
      },
      assessmentResult: true,
      assessmentVersion: true,
      userAnswers: true,
    },
  });

  if (!attempt || !attempt.assessmentResult) {
    throw new Error("Assessment result is not available for report generation");
  }

  // Load compiled Handlebars template dynamically
  const templatePath = path.join(
    process.cwd(),
    "src",
    "lib",
    "report",
    "reportTemplate.html",
  );
  const templateHtml = await fs.readFile(templatePath, "utf-8");
  const compiledTemplate = Handlebars.compile(templateHtml);

  // Load local JS libraries for offline rendering
  if (!chartJsScript) {
    chartJsScript = await getJsLibrary("chart.js");
  }
  if (!chartDataLabelsScript) {
    chartDataLabelsScript = await getJsLibrary("chartjs-plugin-datalabels.js");
  }

  // Define default values (test-title & domain-agnostic unless overridden by template or Stream Identifier)
  const institution = (attempt.user as any).institution;
  const institutionDisplayName = (institution && institution.name) || "KYP5";

  const fallbackTemplate = {
    coverTitle: "",
    page7Heading: "Domain Aptitude Assessment based on intrinsic factors. These are illustrative career options, not rankings.",
    coverSubtitle: "",
    disclaimerText:
      `The information provided herein is confidential, privileged and protected by work-product immunity and laws related to intellectual property. The contents reflect evaluations derived from psychometric analysis and interpretation by experts. This publication is for informational purposes only. Discuss individual concerns and circumstances with a qualified counselor before making decisions affecting health or welfare. ${institutionDisplayName} accepts no liability for actions taken solely on the basis of this report unless confirmed in writing.`,
    aboutUsContent:
      "Our mission is to empower individuals to unlock their potential and navigate their unique journeys with confidence. We believe everyone possesses inherent strengths and talents waiting to be discovered.",
    importanceContent: "",
    resultIntro:
      "The percentages reproduce the relative distribution displayed in the assessment. They are not probabilities of admission, measures of intelligence, or guarantees of career success.",
    recommendationIntro:
      "Consider focusing on a specific area of study or career pathway aligned with your top profile. Further evaluative assessments and consultation with accredited counselors are recommended.",
    recommendedTest:
      institution && institution.name
        ? `${institution.name} Aptitude Interpretive Analysis`
        : "KYP5 LIFE Interpretive Analysis (KLIA)",
  };

  const config = (attempt.assessmentVersion?.config as any) || {};
  const versionTemplate =
    config.reportTemplate || attempt.test.reportTemplate || {};
  const brandingOverrides =
    versionTemplate.brandingConfig && typeof versionTemplate.brandingConfig === "object"
      ? Object.fromEntries(
          Object.entries({
            coverSubtitle: (versionTemplate.brandingConfig as any).coverSubtitle,
            aboutUsContent: (versionTemplate.brandingConfig as any).aboutUsContent,
            importanceContent: (versionTemplate.brandingConfig as any).importanceContent,
            resultIntro: (versionTemplate.brandingConfig as any).resultIntro,
            recommendationIntro: (versionTemplate.brandingConfig as any).recommendationIntro,
            disclaimerText: (versionTemplate.brandingConfig as any).disclaimerText,
          }).filter(([, v]) => v !== null && v !== undefined && v !== "")
        )
      : {};
  const template: any = {
    ...fallbackTemplate,
    ...brandingOverrides,
    ...Object.fromEntries(
      Object.entries(versionTemplate).filter(([, v]) => v !== null && v !== undefined && v !== "")
    ),
  };
  let result = attempt.assessmentResult;

  // Auto-recalculate if snapshot was empty/all-zero despite answered questions
  const existingRanked = Array.isArray(result.rankedGroups) ? result.rankedGroups : [];
  const existingRawValues = Object.values((result.rawScores as Record<string, any>) || {});
  const allRawZero =
    existingRawValues.length === 0 ||
    existingRawValues.every((v) => Number(v || 0) === 0);
  const hasAnswered = (attempt.userAnswers || []).some(
    (a: any) => Boolean(a.selectedOptionId) || a.isAnswered,
  );

  if ((existingRanked.length === 0 || allRawZero) && hasAnswered) {
    try {
      const freshAttempt = await prismaClient.testAttempt.findUnique({
        where: { id: attemptId },
        include: {
          test: {
            include: {
              questions: {
                where: { isDeleted: false },
                include: { options: true },
              },
            },
          },
          assessmentVersion: true,
          userAnswers: true,
        },
      });
      if (freshAttempt) {
        const recalculated = await calculateAssessmentResult(prismaClient, freshAttempt);
        const saved = await saveAssessmentResult(prismaClient, attemptId, recalculated);
        result = saved;
      }
    } catch (recalcErr) {
      console.warn("[Report Generator] Auto-recalculation skipped:", recalcErr);
    }
  }

  // Query active groups to override colors with live colors
  const activeGroups = await prismaClient.assessmentGroup.findMany({
    where: { isActive: true },
  });
  const groupColorsMap = new Map(activeGroups.map((g: any) => [g.id, g.color]));

  const rankedGroups = (Array.isArray(result.rankedGroups)
    ? result.rankedGroups
    : []).map((rg: any) => ({
      ...rg,
      color: groupColorsMap.get(rg.groupId) || rg.color || "#0b73c8",
    }));

  // Load snapshot properties from version config test
  const testInfo = config.test || attempt.test;

  // Resolve branding config details
  const brandingConfig = template.brandingConfig || {};

  let resolvedLogoUrl = (institution && institution.logoUrl)
    || brandingConfig.logoUrl
    || "https://kyp5.vibrantick.org/assets/main-logo-CLlNxqg9.png";

  if (resolvedLogoUrl && !resolvedLogoUrl.startsWith("http") && !resolvedLogoUrl.startsWith("data:")) {
    const cleanPath = resolvedLogoUrl.replace(/^\//, "");
    try {
      const fullPath = path.join(process.cwd(), "public", cleanPath);
      const data = await fs.readFile(fullPath);
      const ext = path.extname(cleanPath).replace(".", "");
      resolvedLogoUrl = `data:image/${ext};base64,${data.toString("base64")}`;
    } catch (e) {
      console.error("[Report Generator] Failed to base64 encode uploaded logo:", e);
      try {
        resolvedLogoUrl = await getBase64Image("logo.png");
      } catch (err) {
        resolvedLogoUrl = "https://kyp5.vibrantick.org/assets/main-logo-CLlNxqg9.png";
      }
    }
  }

  const rawCoverTitle = String(versionTemplate.coverTitle || testInfo.title || "Assessment Report").trim();
  const isStreamTest = /stream/i.test(rawCoverTitle) || /stream/i.test(String(testInfo.title || ""));
  const isAllUpperTitle = rawCoverTitle === rawCoverTitle.toUpperCase() && /[A-Z]/.test(rawCoverTitle);
  const coverTitleText = isAllUpperTitle
    ? rawCoverTitle
        .toLowerCase()
        .replace(/\b\w/g, (ch) => ch.toUpperCase())
    : rawCoverTitle;
  const coverTitleParts = coverTitleText.split(/\s+/);
  const coverTitleFirst = coverTitleParts[0] || "Assessment";
  const coverTitleRest = coverTitleParts.slice(1).join(" ");

  if (!template.importanceContent) {
    template.importanceContent = isStreamTest
      ? `A choice of subjects can influence the direction of later education and career. The ${institutionDisplayName} General Aptitude Assessment is intended to support that decision by considering aptitude, temperament and natural propensities.`
      : "Choosing the right academic and career direction can shape your long-term growth. This Aptitude Assessment is intended to support that decision by considering your interests, temperament, and natural propensities.";
  }

  const resolvedCoverSubtitle =
    template.coverSubtitle ||
    (isStreamTest
      ? "A personalized guide to subject streams and career exploration."
      : "A personalized guide to your aptitude, strengths, and career exploration.");

  const branding = {
    logoUrl: resolvedLogoUrl,
    logoBase64: resolvedLogoUrl,
    hasCustomInstitutionLogo: Boolean(institution && institution.logoUrl),
    institutionName: institutionDisplayName,
    institutionNameUpper: String(institutionDisplayName).toUpperCase(),
    phone1: (institution && institution.phone1) || brandingConfig.phone1 || "+91 85688 05400",
    phone2: (institution && institution.phone2) || brandingConfig.phone2 || "+91 98788 53633",
    email: (institution && institution.email) || brandingConfig.email || "info@kyp5.com",
    coverTitle: coverTitleText,
    coverTitleFirst,
    coverTitleRest,
    coverTitleUpper: String(coverTitleText).toUpperCase(),
    coverSubtitle: resolvedCoverSubtitle,
    page4Title: isStreamTest ? "Why stream choice matters" : "Why career direction matters",
    page4Subtitle: isStreamTest
      ? "Discover the most appropriate subject stream for your interests, aptitude and temperament."
      : "Discover the most appropriate academic and career path for your interests, aptitude and temperament.",
    page4ChoicePill: isStreamTest ? "Informed stream choice" : "Informed career choice",
    page7Title: isStreamTest ? "Your stream profile" : "Your assessment profile",
    page7Subtitle: isStreamTest
      ? "Subject and stream choice with the aid of the aptitude assessment."
      : "Relative aptitude and career domain distribution from your assessment.",
    page7Heading: template.page7Heading,
    resultFormat: testInfo.resultFormat || "PIE",
  };

  // Convert images & Heritage SVGs to base64 dynamically so they load 100% reliably in headless Puppeteer
  const [
    bgKyo5Base64,
    whyBase64,
    assesmentBase64,
    importanceBase64,
    css,
    svgStudentJourney,
    svgGuidedLearning,
    svgSpark,
    svgCompass,
    svgPerson,
    svgFlag,
    svgBook,
    svgCheck,
    svgHealth,
    svgDental,
    svgDna,
    svgCode,
    svgFinance,
    svgPeople,
    svgClinicalScience,
    svgStreamDistribution,
  ] = await Promise.all([
    getBase64Image("bg-kyo5.png"),
    getBase64Image("why.png"),
    getBase64Image("assesment.png"),
    getBase64Image("importance.png"),
    getReportCss(),
    getBase64Svg("student-journey.svg"),
    getBase64Svg("guided-learning.svg"),
    getBase64Svg("spark.svg"),
    getBase64Svg("compass.svg"),
    getBase64Svg("person.svg"),
    getBase64Svg("flag.svg"),
    getBase64Svg("book.svg"),
    getBase64Svg("check.svg"),
    getBase64Svg("health.svg"),
    getBase64Svg("dental.svg"),
    getBase64Svg("dna.svg"),
    getBase64Svg("code.svg"),
    getBase64Svg("finance.svg"),
    getBase64Svg("people.svg"),
    getBase64Svg("clinical-science.svg"),
    getBase64Svg("stream-distribution.svg"),
  ]);

  const svgsByFile: Record<string, string> = {
    "student-journey.svg": svgStudentJourney,
    "guided-learning.svg": svgGuidedLearning,
    "spark.svg": svgSpark,
    "compass.svg": svgCompass,
    "person.svg": svgPerson,
    "flag.svg": svgFlag,
    "book.svg": svgBook,
    "check.svg": svgCheck,
    "health.svg": svgHealth,
    "dental.svg": svgDental,
    "dna.svg": svgDna,
    "code.svg": svgCode,
    "finance.svg": svgFinance,
    "people.svg": svgPeople,
    "clinical-science.svg": svgClinicalScience,
    "stream-distribution.svg": svgStreamDistribution,
  };

  const svgs = {
    studentJourney: svgStudentJourney,
    guidedLearning: svgGuidedLearning,
    spark: svgSpark,
    compass: svgCompass,
    person: svgPerson,
    flag: svgFlag,
    book: svgBook,
    check: svgCheck,
    health: svgHealth,
    dental: svgDental,
    dna: svgDna,
    code: svgCode,
    finance: svgFinance,
    people: svgPeople,
    clinicalScience: svgClinicalScience,
    streamDistribution: svgStreamDistribution,
  };

  // Map groups into Chart.js format
  const chartLabels = rankedGroups
    .map((g: any) => JSON.stringify(g.name))
    .join(", ");
  const chartData = rankedGroups
    .map((g: any) => g.percentage.toFixed(2))
    .join(", ");
  const chartColors = rankedGroups
    .map((g: any) => JSON.stringify(g.color || "#0070c9"))
    .join(", ");

  // Map career clusters from the group content snapshots and live subgroups
  const groupContentSnapshot = Array.isArray(result.groupContentSnapshot)
    ? result.groupContentSnapshot
    : [];

  const rankedGroupIds = rankedGroups.map((rg: any) => rg.groupId);
  const liveSubGroupsList = await prismaClient.assessmentSubGroup.findMany({
    where: {
      groupId: { in: rankedGroupIds },
      isActive: true,
    },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
  });

  const clusters = rankedGroups.map((rg: any) => {
    const groupSubGroups = liveSubGroupsList.filter((sg: any) => sg.groupId === rg.groupId);
    let careers = groupSubGroups.map((sg: any) => sg.name);

    if (careers.length === 0) {
      const content = groupContentSnapshot.find(
        (c: any) => c.groupId === rg.groupId,
      );
      if (content && content.recommendedCareers) {
        if (Array.isArray(content.recommendedCareers)) {
          careers = content.recommendedCareers.map((c: any) =>
            typeof c === "string" ? c : c.name || c.title || "",
          );
        } else if (typeof content.recommendedCareers === "string") {
          try {
            const parsed = JSON.parse(content.recommendedCareers);
            if (Array.isArray(parsed)) {
              careers = parsed.map((c: any) =>
                typeof c === "string" ? c : c.name || c.title || "",
              );
            }
          } catch (e) {
            careers = [content.recommendedCareers];
          }
        }
      }
    }

    // Limit to 5 careers matching the reference template structure
    careers = careers.filter(Boolean).slice(0, 5);

    const matchedGroup = activeGroups.find((g: any) => g.id === rg.groupId);
    const clusterNameText = matchedGroup?.groupCluster || rg.groupCluster || rg.name || "";
    let clusterName = clusterNameText.toUpperCase();
    if (!clusterName.includes("CLUSTER")) {
      clusterName = `${clusterName} CAREER CLUSTER`;
    }

    return {
      clusterName,
      color: rg.color || "#0b73c8",
      careers:
        careers.length > 0
          ? careers
          : ["General Careers matching your profile"],
      percentage: rg.percentage.toFixed(0),
    };
  });

  // Load groups to process - Take all ranked groups (sorted by rank)
  let groupsToProcess: any[] = [];
  if (rankedGroups && rankedGroups.length > 0) {
    groupsToProcess = rankedGroups;
  } else if (result.primaryGroup) {
    groupsToProcess = [
      result.primaryGroup,
      ...(result.secondaryGroup ? [result.secondaryGroup] : []),
      ...(result.tertiaryGroup ? [result.tertiaryGroup] : []),
    ];
  } else {
    // Fallback: Fetch mapped groups
    const mappings = await prismaClient.assessmentGroupMapping.findMany({
      where: { testId: attempt.testId, isActive: true },
      include: { group: true },
      orderBy: { order: "asc" }
    });
    groupsToProcess = mappings.map((m: any) => ({
      groupId: m.group.id,
      name: m.group.name,
      color: m.group.color || "#0b73c8",
      description: m.group.description || "",
      groupCluster: m.group.groupCluster
    }));
  }

  // Fetch and format domain details for all processed groups
  const domainDetails: any[] = [];
  for (const [idx, group] of groupsToProcess.entries()) {
    const subgroups = await prismaClient.assessmentSubGroup.findMany({
      where: {
        groupId: group.groupId || group.id,
        isActive: true,
      },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    });

    let description = group.description;
    let groupCluster = group.groupCluster;
    if (!description || !groupCluster) {
      const liveGroup = await prismaClient.assessmentGroup.findUnique({
        where: { id: group.groupId || group.id }
      });
      if (liveGroup) {
        if (!description) description = liveGroup.description;
        if (!groupCluster) groupCluster = liveGroup.groupCluster;
      }
    }

    const clusterTitle = groupCluster || group.name || "Career Cluster";
    const clusterSvgFile = pickSvgFilename(`${clusterTitle} ${group.name}`);
    const careersList = subgroups.map((sub: any) => ({
      name: sub.name,
      value: sub.description || "",
      iconDataUri: svgsByFile[pickSvgFilename(sub.name)] || svgs.compass,
    }));

    const groupClusters = [
      {
        groupCluster: clusterTitle,
        careers: careersList,
      }
    ];

    domainDetails.push({
      id: group.groupId || group.id,
      name: group.name,
      isPrimary: idx === 0,
      color: groupColorsMap.get(group.groupId || group.id) || group.color || "#0b73c8",
      description: description || "",
      clusters: groupClusters,
      groupCluster: clusterTitle,
      clusterTitle,
      iconDataUri: svgsByFile[clusterSvgFile] || svgs.compass,
      careers: careersList,
    });
  }

  // Build relative stream distribution (normalised to 100% across groups) for donut & legend
  const barPalette = ["#1D6FE8", "#089E7A", "#6366F1", "#F59E0B", "#0EA5E9"];
  const sourceGroups = rankedGroups.length > 0 ? rankedGroups : groupsToProcess;
  const totalPctSum = sourceGroups.reduce(
    (sum: number, rg: any) => sum + Math.max(0, Number(rg.percentage ?? 0)),
    0,
  );
  const totalRawSum = sourceGroups.reduce(
    (sum: number, rg: any) => sum + Math.max(0, Number(rg.rawScore ?? 0)),
    0,
  );

  const rankedGroupsFormatted = sourceGroups.map(
    (rg: any, idx: number) => {
      const rawPct = Math.max(0, Number(rg.percentage ?? 0));
      const rawVal = Math.max(0, Number(rg.rawScore ?? 0));
      const pct =
        totalPctSum > 0
          ? (rawPct / totalPctSum) * 100
          : totalRawSum > 0
            ? (rawVal / totalRawSum) * 100
            : 0;
      const isZero = pct <= 0.01;
      const sliceColor = isZero ? "#CBD5E1" : barPalette[idx % barPalette.length];
      return {
        name: rg.name,
        percentage: pct,
        percentageFormatted: isZero ? "0" : pct.toFixed(1),
        percentageLabel: isZero ? "0%*" : `${pct.toFixed(1)}%`,
        barWidth: isZero ? 0 : Math.max(4, Math.min(100, pct)),
        barColor: sliceColor,
        dotColor: sliceColor,
        isZero,
        isFirst: idx === 0,
      };
    }
  );

  const nonZeroSlices = rankedGroupsFormatted.filter((g: any) => !g.isZero);
  const donutLabelsJson = JSON.stringify(
    nonZeroSlices.length > 0 ? nonZeroSlices.map((g: any) => g.name) : ["No Data"]
  );
  const donutDataJson = JSON.stringify(
    nonZeroSlices.length > 0 ? nonZeroSlices.map((g: any) => Number(g.percentage.toFixed(2))) : [100]
  );
  const donutColorsJson = JSON.stringify(
    nonZeroSlices.length > 0 ? nonZeroSlices.map((g: any) => g.barColor) : ["#E2E8F0"]
  );

  const primaryGroupFormatted = rankedGroupsFormatted[0] || {
    name: domainDetails[0]?.name || "Assessment Profile",
    percentageFormatted: "0",
    percentageLabel: "0%",
  };

  const zeroGroups = rankedGroupsFormatted.filter((g: any) => g.isZero).map((g: any) => g.name);
  const zeroGroupsFootnote =
    zeroGroups.length === 1
      ? `* ${zeroGroups[0]} had no visible share in this distribution.`
      : zeroGroups.length > 1
      ? `* ${zeroGroups.slice(0, -1).join(", ")} and ${zeroGroups[zeroGroups.length - 1]} had no visible share in this distribution.`
      : "";

  const winningDomain = domainDetails[0] || null;
  const rawClusterTitle = winningDomain?.clusterTitle || winningDomain?.name || "Recommended Cluster";
  const clusterPhrase = rawClusterTitle.toLowerCase().includes("cluster")
    ? rawClusterTitle
    : `${rawClusterTitle} cluster`;
  const primaryCluster = {
    title: rawClusterTitle,
    phrase: clusterPhrase,
    subItemsLine:
      winningDomain?.careers?.length > 0
        ? winningDomain.careers.map((c: any) => c.name).slice(0, 4).join(" / ")
        : winningDomain?.description || "Tailored career pathways based on your aptitude",
    heroIconDataUri:
      winningDomain && pickSvgFilename(winningDomain.clusterTitle) === "health.svg"
        ? svgs.clinicalScience
        : winningDomain?.iconDataUri || svgs.clinicalScience,
    careers: (winningDomain?.careers || []).slice(0, 4),
  };

  const studentNameRaw = attempt.user.name || "Student";
  const studentInitial = studentNameRaw.trim().charAt(0).toUpperCase() || "S";
  const totalQuestions = Number(attempt.totalQuestions || 0);
  const attemptedCount = Number(attempt.attemptedCount || 0);
  const isIncompleteAssessment = totalQuestions > 0 && attemptedCount < totalQuestions;
  const unattemptedCount = Math.max(0, totalQuestions - attemptedCount);

  // Prepare dynamic data object
  const html = compiledTemplate({
    template,
    branding,
    svgs,
    test: testInfo,
    domainDetails,
    winningGroup: winningDomain,
    primaryGroup: primaryGroupFormatted,
    primaryCluster,
    rankedGroupsFormatted,
    zeroGroupsFootnote,
    isIncompleteAssessment,
    totalQuestions,
    attemptedCount,
    unattemptedCount,
    student: {
      ...attempt.user,
      name: studentNameRaw,
      initial: studentInitial,
      gender: attempt.user.gender || "-",
      fatherName: attempt.user.fatherName || "-",
      motherName: attempt.user.motherName || "-",
      phone: attempt.user.phone || "-",
      email: attempt.user.email || "-",
      schoolCode:
        attempt.user.teacherReferrer ||
        institution?.referralCode ||
        attempt.user.schoolInstitute ||
        "-",
      dateOfBirth: formatDate(attempt.user.dateOfBirth) || "-",
      address:
        [attempt.user.address, attempt.user.city, attempt.user.state]
          .filter(Boolean)
          .join(", ") ||
        attempt.user.address ||
        "-",
    },
    attempt,
    result,
    generatedOn: formatDate(new Date()),
    bgKyo5Base64,
    whyBase64,
    assesmentBase64,
    importanceBase64,
    css,
    chartLabels,
    chartData,
    chartColors,
    donutLabelsJson,
    donutDataJson,
    donutColorsJson,
    clusters,
    chartJsScript,
    chartDataLabelsScript,
  });


  const reportsDir = path.join(process.cwd(), "public", "reports");
  await fs.mkdir(reportsDir, { recursive: true });

  const safeName =
    `${attempt.user.name || "student"}-${testInfo.title || "assessment"}`
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase();
  const fileName = `${safeName}-${attempt.id}.pdf`;
  const filePath = path.join(reportsDir, fileName);

  const browser = await getBrowserInstance();
  const context = await browser.createBrowserContext();

  try {
    const page = await context.newPage();

    if (process.env.DEBUG_PUPPETEER === "true") {
      page.on("console", (msg: any) => console.log("[Puppeteer Page Log]:", msg.text()));
    }
    page.on("pageerror", (err: any) => console.error("[Puppeteer Page Error]:", err?.message || err));

    // Using load instead of networkidle0 as we have no external script loads now (they are local/inlined).
    // This completes instantly even when offline!
    await page.setContent(html, { waitUntil: "load" as any });
    await page.pdf({
      path: filePath,
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
    });
  } finally {
    await context.close().catch(() => {});
  }

  return {
    filePath,
    fileName,
  };
}
