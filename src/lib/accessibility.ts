/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Lightweight WCAG checks on converted page HTML.
 * Split into DOM fact collection and a pure audit so the rules are unit testable in node.
 */

import type { AccessibilityIssue } from './types.ts';

/** What the audit needs to know about a page, extracted from its HTML. */
export interface AccessibilityFacts {
  headingTags: string[]; // tag names in document order, e.g. ['H4', 'H5']
  text: string; // lowercased text content
  hasVisualDesc: boolean;
  hasPlaceholders: boolean;
  imageAlts: string[]; // alt of every <img> ('' when missing)
}

/** Parses the HTML (inert DOMParser document). Without a DOM it returns empty facts. */
export const collectAccessibilityFacts = (html: string): AccessibilityFacts => {
  if (typeof DOMParser === 'undefined') {
    return { headingTags: [], text: '', hasVisualDesc: false, hasPlaceholders: false, imageAlts: [] };
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  return {
    headingTags: Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6')).map(h => h.tagName),
    text: doc.body.textContent?.toLowerCase() || '',
    hasVisualDesc: doc.querySelector('.visual-desc') !== null,
    hasPlaceholders: doc.querySelector('diagram-placeholder') !== null,
    imageAlts: Array.from(doc.querySelectorAll('img')).map(img => img.alt),
  };
};

export const auditAccessibilityFacts = (facts: AccessibilityFacts): AccessibilityIssue[] => {
  const issues: AccessibilityIssue[] = [];

  // Check heading hierarchy
  let lastLevel = 3; // Template starts at h3 for page sections, so page content should be h4+
  facts.headingTags.forEach((tagName) => {
    const level = parseInt(tagName[1]);
    if (level > lastLevel + 1) {
      issues.push({
        type: 'warning',
        message: `Heading level skipped: ${tagName} follows a level ${lastLevel} context.`
      });
    }
    lastLevel = level;
  });

  // Check for visual descriptions if diagrams are mentioned
  const text = facts.text;
  const hasDiagramKeywords = ['diagram', 'graph', 'chart', 'figure', 'illustration', 'sketch', 'drawing'].some(kw => text.includes(kw));

  if (hasDiagramKeywords && !facts.hasVisualDesc && !facts.hasPlaceholders) {
    issues.push({
      type: 'warning',
      message: 'Diagram keywords detected but no .visual-desc container or diagram placeholder found for accessibility.'
    });
  }

  // Check for alt text on any images in the content
  facts.imageAlts.forEach((alt) => {
    if (!alt) {
      issues.push({
        type: 'error',
        message: 'Image found in content without alt text.'
      });
    }
  });

  // Check for MathJax delimiters
  const hasMath = text.includes('\\(') || text.includes('\\[') || text.includes('$');
  if (hasMath && !text.includes('\\(') && !text.includes('\\[') && text.includes('$')) {
    issues.push({
      type: 'error',
      message: 'Single dollar sign ($) detected for math. Use \\( and \\[ for better accessibility.'
    });
  }

  return issues;
};

export const checkAccessibility = (html: string): AccessibilityIssue[] =>
  auditAccessibilityFacts(collectAccessibilityFacts(html));
