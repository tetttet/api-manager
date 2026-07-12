const { PDFParse } = require("pdf-parse");
const mammoth = require("mammoth");

const maxExtractedTextLength = 160000;
const plainTextExtensions = new Set(["txt", "md", "csv", "tsv", "log"]);
const htmlExtensions = new Set(["html", "htm"]);

function getString(value, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback;
}

function getFileExtension(fileName) {
  const extension = getString(fileName).split(".").pop();

  return extension ? extension.toLowerCase() : "";
}

function normalizeWhitespace(text) {
  return getString(text)
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

function stripHtml(text) {
  return normalizeWhitespace(
    text
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|section|article|li|tr|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/g, "'"),
  );
}

function truncateExtraction(text) {
  const normalizedText = normalizeWhitespace(text);

  if (normalizedText.length <= maxExtractedTextLength) {
    return {
      text: normalizedText,
      truncated: false,
    };
  }

  return {
    text: normalizedText.slice(0, maxExtractedTextLength).trimEnd(),
    truncated: true,
  };
}

function formatJsonValue(value, depth = 0) {
  if (depth > 8) {
    return "[Max depth reached]";
  }

  if (Array.isArray(value)) {
    return value
      .map((item, index) => `Item ${index + 1}:\n${formatJsonValue(item, depth + 1)}`)
      .join("\n\n");
  }

  if (value && typeof value === "object") {
    return Object.entries(value)
      .map(([key, entryValue]) => {
        if (
          entryValue &&
          typeof entryValue === "object" &&
          !Array.isArray(entryValue)
        ) {
          return `${key}:\n${formatJsonValue(entryValue, depth + 1)}`;
        }

        if (Array.isArray(entryValue)) {
          return `${key}:\n${formatJsonValue(entryValue, depth + 1)}`;
        }

        return `${key}: ${String(entryValue ?? "")}`;
      })
      .join("\n");
  }

  return String(value ?? "");
}

async function extractPdfText(buffer) {
  const parser = new PDFParse({ data: buffer });

  try {
    const result = await parser.getText();

    return result.text || "";
  } finally {
    await parser.destroy();
  }
}

async function extractDocxText(buffer) {
  const result = await mammoth.extractRawText({ buffer });

  return result.value || "";
}

function extractJsonText(buffer) {
  const text = buffer.toString("utf8");
  const parsed = JSON.parse(text);

  return formatJsonValue(parsed);
}

function getExtractor(extension, mimeType) {
  if (extension === "pdf" || mimeType === "application/pdf") {
    return {
      name: "pdf-parse",
      extract: extractPdfText,
    };
  }

  if (
    extension === "docx" ||
    mimeType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return {
      name: "mammoth",
      extract: extractDocxText,
    };
  }

  if (extension === "json" || mimeType === "application/json") {
    return {
      name: "json",
      extract: extractJsonText,
    };
  }

  if (htmlExtensions.has(extension) || mimeType === "text/html") {
    return {
      name: "html",
      extract: (buffer) => stripHtml(buffer.toString("utf8")),
    };
  }

  if (plainTextExtensions.has(extension) || mimeType.startsWith("text/")) {
    return {
      name: "text",
      extract: (buffer) => buffer.toString("utf8"),
    };
  }

  return null;
}

async function extractKnowledgeDocument(file) {
  const fileName = getString(file?.originalname);
  const mimeType = getString(file?.mimetype, "application/octet-stream");
  const extension = getFileExtension(fileName);
  const extractor = getExtractor(extension, mimeType);
  const baseMetadata = {
    extension,
    mimeType,
    maxLength: maxExtractedTextLength,
  };

  if (!file?.buffer || !extractor) {
    return {
      text: "",
      metadata: {
        ...baseMetadata,
        status: "unsupported",
        extractor: null,
        charCount: 0,
        truncated: false,
        error:
          "This file type is not readable as a document. Upload PDF, DOCX, JSON, TXT, CSV, or HTML, or import spreadsheets on the Tables page.",
      },
    };
  }

  try {
    const extractedText = await extractor.extract(file.buffer);
    const { text, truncated } = truncateExtraction(extractedText);

    if (!text) {
      return {
        text: "",
        metadata: {
          ...baseMetadata,
          status: "empty",
          extractor: extractor.name,
          charCount: 0,
          truncated: false,
          error: "No readable text was extracted from this file.",
        },
      };
    }

    return {
      text,
      metadata: {
        ...baseMetadata,
        status: "extracted",
        extractor: extractor.name,
        charCount: text.length,
        truncated,
      },
    };
  } catch (error) {
    return {
      text: "",
      metadata: {
        ...baseMetadata,
        status: "failed",
        extractor: extractor.name,
        charCount: 0,
        truncated: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to extract readable text from this file.",
      },
    };
  }
}

module.exports = {
  extractKnowledgeDocument,
};
