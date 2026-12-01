/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Every prompt sent to the model, as plain string builders.
 * Conversion prompts ask for Markdown + LaTeX + `[[...]]` markers; the deterministic
 * builder in markdown.ts turns that into HTML, so the model never writes tags.
 */

import type { ManualSelection } from './types.ts';

/** Output-format rules shared by every prompt that produces page Markdown. */
const MARKDOWN_FORMAT_RULES = `
          OUTPUT FORMAT: MARKDOWN + LATEX (STRICT):
          - Write plain Markdown only. NEVER write HTML tags of any kind.
          - Headings:
            * "## " for ALL numbered questions, primary topic titles, theorem headings, or major section markers (e.g. "## 1. What should I leave out of my formal proofs?", "## 5. How do I prove something is a sup?", "## 24. What is Cauchyness good for?").
            * "### " for sub-headings, sub-methods, cases, or secondary step headings (e.g. "### Sequential Option:", "### \\( \\epsilon - \\delta \\) Option:").
            * "#### " only for a third level if the notes clearly have one.
            * NEVER use a single "# " heading.
            * NEVER separate a number from its title (NEVER write "24." on one line and the title on the next; ALWAYS write "## 24. Title").
          - Paragraphs are separated by a blank line.
          - Lists: "- item" for bullets and "1. item" for numbered steps; indent nested items by 3 spaces. Keep the original numbering.
          - "> " for quoted text, GitHub pipe tables (with a header row and a |---| separator row) for tables.
          - **bold**, *italic*, and \`code\` for inline formatting.
          - Put a blank line before and after every heading, list, table, and marker line.

          NO BOXES OR CALLOUT CONTAINERS (STRICT MANDATE):
          - NEVER put content into boxes, cards, callouts, or decorative wrappers.
          - All content MUST flow naturally as headings, paragraphs, lists, quotes, and tables.
          - If a note is a definition, theorem, example, solution, or remark, present it as clean text with an inline bold label (e.g. "**Definition:** [text]", "**Theorem [Name]:** [statement]", "**Example:** [text]", "**Solution:** [text]").

          MATH RENDERING (EXTREMELY IMPORTANT):
          - Use LaTeX with MathJax delimiters: \\( inline math \\) and \\[ display math \\].
          - NEVER use single dollar signs ($) or double dollar signs ($$) for math.
          - If a formula is on its own line in the notes, use \\[ ... \\] on its own line.
          - Ensure all mathematical symbols, sub/superscripts, integrals, Greek letters, and equations are captured with 100% LaTeX precision.
          - Never escape characters inside math for Markdown; write LaTeX exactly as it should render.

          ILLEGIBLE WRITING:
          - If a word or symbol cannot be read, write [[illegible]], or [[illegible: best guess]] if you have a reasonable guess. Never invent content.

          ANNOTATIONS & MARGIN NOTES (NATURAL UNBOXED FLOW):
          - If the notes contain handwritten annotations, margin comments, instructor remarks, student additions, or corrections:
            * Transcribe them naturally as ordinary paragraphs where they appear in the original notes.
            * Use a bold inline label to denote the note type (e.g. "**Note:** [text]", "**Margin Note:** [text]", "**Correction:** [text]", "**Instructor Remark:** [text]").
            * NEVER wrap notes in boxes or callouts.
`;

const ACCURACY_RULES = `
          CRITICAL ACCURACY & CONTENT MANDATE:
          - Transcribe every word, formula, and symbol exactly as written.
          - Do NOT summarize, omit, rephrase, or add information that is not in the image.
          - Preserve all worked examples with step-by-step solutions exactly as written.
`;

const RETURN_MARKDOWN_ONLY = `
          Return ONLY the Markdown. Do not wrap it in code fences (\`\`\`markdown) and do not add any commentary.
`;

/** Page transcription (text only / side-by-side modes). */
export const buildTranscriptionPrompt = (): string => `
          Transcribe the attached handwritten lecture notes page into clean, well-structured Markdown with LaTeX math. The result is converted to a WCAG 2.2 Level AA compliant web page.
          ${ACCURACY_RULES}
          ${MARKDOWN_FORMAT_RULES}
          VISUAL DESCRIPTIONS:
          - For any diagram, graph, or illustration, write a line of the form
            [[DESCRIBE: detailed description]]
            on its own line exactly where it appears, explaining axes, trends, labels, formulas, and connections.
          ${RETURN_MARKDOWN_ONLY}
        `;

/** Page transcription with figure markers for the given diagram selections (0-based, matching diag-N). */
export const buildInlineDiagramsPrompt = (selections: ManualSelection[]): string => `
          Transcribe the attached handwritten lecture notes page into clean, well-structured Markdown with LaTeX math and INLINE DIAGRAMS. The result is converted to a WCAG 2.2 Level AA compliant web page.
          ${ACCURACY_RULES}
          ${MARKDOWN_FORMAT_RULES}
          DIAGRAM PLACEMENT (MANDATORY):
          I have manually identified ${selections.length} diagrams on this page at the following normalized coordinates [ymin, xmin, ymax, xmax] (0-1000):
          ${selections.map((s, idx) => `Figure ${idx}: [${s.bounds.ymin}, ${s.bounds.xmin}, ${s.bounds.ymax}, ${s.bounds.xmax}] ${s.alt ? `(User Provided Alt: ${s.alt})` : ''}`).join('\n')}

          DIAGRAMS VS ANNOTATIONS MANDATE:
          - Only place figure markers for the identified diagrams (graphs, plots, sketches, flowcharts).
          - Handwritten text, margin notes, callout arrows, and instructor remarks are ANNOTATIONS, NOT diagrams, and MUST be transcribed as ordinary text.

          For each figure listed above, write exactly one line of the form
            [[FIGURE n: detailed description of the diagram]]
          on its own line exactly where the diagram appears in the notes, where n is the figure number given above (0, 1, 2, ...).
          Use each figure number once. Do not invent figure numbers that are not listed.

          DESCRIPTION GUIDELINES (CRITICAL FOR ACCESSIBILITY):
          - MANDATORY: The description MUST NOT be empty. Provide a comprehensive, high-fidelity description for every figure.
          - If a 'User Provided Alt' is given, use it as a starting point but expand it into a full technical description.
          - If NO 'User Provided Alt' is given, generate a complete description from scratch based on the visual content explaining axes, trends, labels, formulas, and connections.
          - Keep the description on the same line as the marker and do not use "]]" inside it.
          - Do NOT also write a separate description paragraph or a [[DESCRIBE: ...]] line for a figure that has a [[FIGURE n: ...]] marker.
          ${RETURN_MARKDOWN_ONLY}
        `;

/** Whole-page diagram detection used by Auto Detect (returns a JSON array of boxes). */
export const buildDetectionPrompt = (): string => `
    Analyze this handwritten lecture notes page and identify ONLY substantial standalone diagrams, graphs, illustrations, or figures.

    EXCLUSION RULES (CRITICAL):
    - DO NOT detect handwritten annotations, margin notes, student remarks, teacher remarks, corrections, stamps, or student marginalia.
    - DO NOT detect handwriting or handwritten text callouts as diagrams.
    - DO NOT detect arrows pointing to text words, pointer arrows, underlines under sentences, bracket markings around formulas, or circles drawn around text.
    - DO NOT detect small inline arrows (e.g. ->, =>, ↑, ↓), minus signs, fraction bars, underlines, or isolated math symbols.
    - DO NOT detect bullet points, single letters, page numbers, simple boxed words, or individual math equations.
    - If something consists of handwritten words, teacher comments, or corrections to existing text, it is an ANNOTATION and MUST be completely ignored during diagram detection.

    INCLUSION RULES:
    - Complete coordinate graphs with axes, data curves, and labels.
    - Standalone drawings, sketches, geometric figures, and physical illustrations.
    - Flowcharts and process block diagrams (GROUP the entire flowchart with all connected boxes and arrows into ONE unified bounding box).
    - Chemical molecular structures and circuit schematics.
    - Hand-drawn data tables and matrix diagrams.

    GROUPING MANDATE:
    - If a visual element contains multiple connected parts (e.g. arrows connecting nodes in a flowchart, or a diagram with a caption/title), encompass the ENTIRE visual assembly in ONE single bounding box [ymin, xmin, ymax, xmax].
    - NEVER crop individual arrows, margin text, or individual words of an annotation.

    Return ONLY a JSON array of objects with 'box_2d' property in normalized coordinates (0-1000).
    Example: [{"box_2d": [100, 200, 300, 400]}]
  `;

/** Diagram detection from inside the manual selector (returns { diagrams: [...] } with labels). */
export const buildSelectorDetectionPrompt = (): string => `
        Identify ONLY substantial standalone diagrams, graphs, charts, geometry, and technical illustrations on this page.

        STRICT EXCLUSIONS (CRITICAL):
        - DO NOT detect handwritten annotations, margin notes, student remarks, teacher comments, or corrections.
        - DO NOT detect underlines under words, circles around text, or curly bracket markings.
        - DO NOT detect arrows pointing to words or sentences (callout arrows).
        - DO NOT detect isolated formulas, equations, single letters, or page numbers.
        - Standalone figures ONLY: coordinate plots with axes, standalone geometric sketches, flowcharts, circuits, or chemical molecules.

        Return their bounding boxes in normalized coordinates [ymin, xmin, ymax, xmax] (0-1000).
        
        Return your response in JSON format:
        {
          "diagrams": [
            { "box_2d": [ymin, xmin, ymax, xmax], "label": "diagram description" }
          ]
        }
      `;

/** "Refine with AI" for one cropped diagram (alt text + short title as JSON). */
export const buildDiagramRefinePrompt = (): string => `
        Analyze this cropped diagram from handwritten lecture notes.
        
        TASK:
        1. Provide an extremely detailed, high-fidelity technical description for accessibility (alt text).
        2. Identify all labels, axes, trends, and components.
        3. If there is background noise, stray marks, or unrelated text, ignore them in your description.
        4. If the diagram is a graph, identify the type, the variables on each axis, and the key data points.
        
        Return your response in JSON format:
        {
          "refinedAlt": "The detailed description here...",
          "suggestedTitle": "A short descriptive title"
        }
      `;

/** Marker that shows the describe pass where the figure sits in the page text. */
export const THIS_FIGURE_MARKER = '>>> THIS FIGURE <<<';

/**
 * Context-aware figure description (describe.ts). `pageContext` is the page Markdown with this
 * figure's marker replaced by THIS_FIGURE_MARKER; returns JSON {title, description}.
 */
export const buildFigureDescribePrompt = (pageContext: string, userAlt?: string): string => `
        You are writing accessible descriptions for a figure cropped from handwritten lecture notes.
        The attached image is the figure. Below is the transcribed text of the page it comes from;
        the line "${THIS_FIGURE_MARKER}" shows exactly where this figure appears. Use the surrounding
        text to understand what the figure shows (the topic, the variables, what it illustrates), but
        describe only what is drawn in the figure.
        ${userAlt ? `\n        The author described it as: "${userAlt.replace(/"/g, "'")}". Respect this when it agrees with the image.\n` : ''}
        PAGE TEXT:
        """
        ${pageContext || '(no transcribed text available)'}
        """

        Return JSON with exactly two fields:
        - "title": a short title of at most 12 words naming what the figure shows (for example "Graph of \\\\(y = x^2\\\\) on \\\\([-2, 2]\\\\)"). Math may use \\\\( \\\\) delimiters.
        - "description": 2 to 5 sentences for someone who cannot see the figure: the type of figure, axes and labels,
          key points, shapes, trends and how it relates to the surrounding text. Math may use \\\\( \\\\) delimiters.
        Do not start with "This image shows". Do not quote long passages of the page text. Ignore stray marks and
        neighbouring handwriting that is not part of the figure. In JSON strings, escape every backslash as \\\\.
      `;

/** "Request AI Changes" applied to one page's Markdown. */
export const buildApplyChangesPrompt = (userRequest: string, markdown: string): string => `
          You are an expert academic editor for accessible lecture notes written in Markdown with LaTeX math.

          USER REQUEST: "${userRequest}"

          CURRENT PAGE MARKDOWN:
          ${markdown}

          INSTRUCTIONS:
          1. Apply the user's request precisely while preserving the overall notes structure.
          2. PRESERVE ALL NUMBERINGS & HEADINGS: Never drop question numbers, section numbers, theorem indices, or list numbers (e.g. 1., 2., 24., Q1., (a), Step 1, Case 1).
          3. Keep the same format rules:
             - "## " with numbers for all primary topics, theorems, and questions (e.g. "## 24. What is Cauchyness good for?"), "### " for sub-headings, cases, or steps. Never use "# ".
             - Never separate a number from its title.
             - Plain Markdown only (paragraphs, "-" / "1." lists, "> " quotes, pipe tables, **bold**, *italic*). NEVER write HTML tags.
             - NO BOXES: never wrap content in boxes or callouts; use inline bold labels such as "**Definition:**" or "**Note:**".
          4. PRESERVE MARKERS: keep every [[FIGURE n: ...]] line (same n, on its own line), every [[DESCRIBE: ...]] line, and every [[illegible...]] marker unless the request specifically asks to change them.
          5. MATH PRECISION: Preserve all LaTeX exactly, with \\( inline \\) and \\[ display \\] delimiters. Never use $ or $$.
          6. Return ONLY the complete updated page Markdown. Do not wrap it in code fences and do not add commentary.
        `;

/** "Refine with AI" in the manual page editor modal (works on the page Markdown). */
export const buildMarkdownRefinePrompt = (markdown: string): string => `
                            You are an expert academic editor for accessible lecture notes written in Markdown with LaTeX math.

                            TASK: Clean up and refine the Markdown structure while maintaining all content, formulas, numberings, and notes structure.

                            CURRENT MARKDOWN:
                            ${markdown}

                            INSTRUCTIONS:
                            1. PRESERVE ALL NUMBERINGS & HEADINGS: Maintain all question numbers, section numbers, theorem labels, and list numbers (e.g. 1., 2., 24., Q1., (a), Step 1).
                            2. UNIFORM HEADING STRUCTURE: Use "## " for primary topics/questions/theorems with numbers included, and "### " for sub-headings/steps/cases. Never use "# ".
                            3. NO BOXES: Never wrap content in boxes or callouts; use inline bold labels such as "**Definition:**". Plain Markdown only, never HTML tags.
                            4. Preserve all LaTeX (\\( inline \\) and \\[ display \\]) and every [[FIGURE n: ...]], [[DESCRIBE: ...]] and [[illegible...]] marker.
                            5. Return ONLY the refined Markdown without code fences.
                          `;

/**
 * Optional "Redraw" pass (redraw.ts): a clean SVG reconstruction of a cropped figure.
 * `viewBox` matches the crop's aspect ratio; context fields are plain text (no LaTeX).
 * Returns JSON {svg, confidence, notes}.
 */
export const buildFigureRedrawPrompt = (
  viewBox: string,
  context: { title?: string; alt?: string; description?: string } = {},
): string => {
  const hints = [
    context.title ? `Title: ${context.title}` : '',
    context.alt ? `Short description: ${context.alt}` : '',
    context.description ? `Details: ${context.description}` : '',
  ].filter(Boolean).map((l) => l.replace(/"/g, "'")).join('\n        ');
  return `
        You are redrawing a hand-drawn figure from lecture notes as a clean, accurate SVG diagram.
        The attached image is the figure. Reproduce what is drawn (axes, curves, shapes, arrows,
        points, labels) faithfully; do not add content that is not in the sketch and do not
        "correct" the mathematics.
        ${hints ? `\n        What the figure is about (from the notes):\n        ${hints}\n` : ''}
        SVG RULES:
        - One <svg> root with viewBox="${viewBox}" and xmlns="http://www.w3.org/2000/svg"; use the
          whole viewBox, keeping the sketch's proportions and layout.
        - Allowed elements only: svg, g, path, rect, circle, ellipse, line, polyline, polygon, text,
          tspan, defs, marker. No images, no scripts, no styles, no foreignObject, no links, no CSS.
        - Use presentation attributes (stroke, fill, stroke-width, font-size, text-anchor, ...), never
          a style attribute. Black strokes on a transparent background; fill="none" for open shapes.
        - Arrowheads: a <marker> inside <defs> referenced with marker-end="url(#id)".
        - Labels: plain text with Unicode math (x², π, √, θ, ≤, →, subscripts like x₁); never LaTeX.
          Keep labels readable (font-size about 28 to 40 viewBox units).
        - Use single quotes for attribute values so the JSON stays readable.

        Return JSON with:
        - "svg": the complete SVG markup.
        - "confidence": a number from 0 to 1, how faithfully the SVG matches the sketch (use a low value
          when parts are unclear, very dense, or impossible to reproduce with simple shapes).
        - "notes": optional, one short sentence about anything you could not reproduce.
      `;
};
