/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Every prompt sent to the model, as plain string builders.
 * Kept in one place so the output format (HTML today) can be swapped later
 * without touching the pipeline or the UI.
 */

import type { ManualSelection } from './types.ts';

/** Page transcription (text only / side-by-side modes). */
export const buildTranscriptionPrompt = (): string => `
          Convert the attached handwritten lecture notes page into a WCAG 2.2 Level AA compliant, clean, semantic HTML document chunk.
          
          CRITICAL ACCURACY & CONTENT MANDATE:
          - Transcribe every word, formula, and symbol exactly as written.
          - Do NOT summarize, omit, rephrase, or add information that is not in the image.
          - Preserve all worked examples with step-by-step solutions exactly as written.
          
          NO BOXES OR CALLOUT CONTAINERS (STRICT MANDATE):
          - NEVER put content into colored boxes, card containers, or decorative wrappers.
          - DO NOT use <div class="definition">, <div class="theorem">, <div class="example">, <div class="important">, <div class="warning">, <div class="solution">, <div class="steps">, or any arbitrary wrapper divs.
          - All content MUST flow naturally using standard, unboxed semantic HTML tags: <h4>, <h5>, <p>, <ul>, <ol>, <li>, <blockquote>, <table>, <code>.
          - If a note is a definition, theorem, example, solution, or remark, present it as clean text with inline bold labeling (e.g. <p><strong>Definition:</strong> [text]</p>, <p><strong>Theorem [Name]:</strong> [statement]</p>, <p><strong>Example:</strong> [text]</p>).

          STRICT UNIFORM TEMPLATE & HEADING STRUCTURE (CONSISTENCY ACROSS ALL PAGES):
          - ALL numbered questions, primary topic titles, theorem headings, or major section markers MUST consistently use <h4> (e.g. <h4>1. What should I leave out of my formal proofs?</h4>, <h4>5. How do I prove something is a sup?</h4>, <h4>24. What is Cauchyness good for?</h4>).
          - NEVER use <h3> inside the page content.
          - NEVER separate a number from its title (e.g. NEVER output <p>24.</p><h4>Title</h4>; ALWAYS write <h4>24. Title</h4>).
          - Use <h5> for sub-headings, sub-methods, or secondary step headings (e.g. <h5>Sequential Option:</h5>, <h5>\\( \\epsilon - \\delta \\) Option:</h5>).
          - Every paragraph or explanation MUST be wrapped in a <p>...</p> tag (never leave bare, unwrapped text).
          - For lists of items, use <ul><li>...</li></ul> or <ol><li>...</li></ol>.

          MATH RENDERING (EXTREMELY IMPORTANT):
          - Use proper MathJax delimiters: \\( inline math \\) and \\[ display math \\].
          - NEVER use single dollar signs ($) or double dollar signs ($$) for math.
          - If a formula is on its own line in the notes, use \\[ ... \\].
          - Ensure all mathematical symbols, sub/superscripts, integrals, Greek letters, and equations are captured with 100% LaTeX precision.

          VISUAL DESCRIPTIONS:
          - For any diagram, graph, or illustration where inline diagram crop is not used, provide a detailed description inside <div class="visual-desc"><strong>Visual Description:</strong> ...</div>.

          ANNOTATIONS & MARGIN NOTES (NATURAL UNBOXED FLOW):
          - If the notes contain handwritten annotations, margin comments, instructor remarks, student additions, or corrections:
            * Transcribe them naturally as inline text within standard <p> paragraphs.
            * Use bold inline labeling to clearly denote the note type (e.g. <p><strong>Note:</strong> [text]</p>, <p><strong>Margin Note:</strong> [text]</p>, <p><strong>Correction:</strong> [text]</p>, <p><strong>Instructor Remark:</strong> [text]</p>).
            * NEVER wrap notes in <aside> or colored callout containers.
            * Flow them naturally where they appear in the original notes.

          Return ONLY the clean HTML chunk. Do not include markdown code fences (\`\`\`html) or wrapper <div class="page-content">.
        `;

/** Page transcription with inline diagram placeholders for the given selections. */
export const buildInlineDiagramsPrompt = (selections: ManualSelection[]): string => `
          Convert the attached handwritten lecture notes page into a clean, WCAG 2.2 Level AA compliant semantic HTML document chunk with INLINE DIAGRAMS.
          
          CRITICAL ACCURACY & CONTENT MANDATE:
          - Transcribe every word, formula, and symbol exactly as written.
          - Do NOT summarize, omit, rephrase, or add information that is not in the image.
          - Preserve all worked examples with step-by-step solutions exactly as written.
          
          NO BOXES OR CALLOUT CONTAINERS (STRICT MANDATE):
          - NEVER put content into colored boxes, card containers, or decorative wrappers.
          - DO NOT use <div class="definition">, <div class="theorem">, <div class="example">, <div class="important">, <div class="warning">, <div class="solution">, <div class="steps">, or any arbitrary wrapper divs.
          - All content MUST flow naturally using standard, unboxed semantic HTML tags: <h4>, <h5>, <p>, <ul>, <ol>, <li>, <blockquote>, <table>, <code>.
          - If a note is a definition, theorem, example, solution, or remark, present it as clean text with inline bold labeling (e.g. <p><strong>Definition:</strong> [text]</p>, <p><strong>Theorem [Name]:</strong> [statement]</p>, <p><strong>Example:</strong> [text]</p>).

          STRICT UNIFORM TEMPLATE & HEADING STRUCTURE (CONSISTENCY ACROSS ALL PAGES):
          - ALL numbered questions, primary topic titles, theorem headings, or major section markers MUST consistently use <h4> (e.g. <h4>1. What should I leave out of my formal proofs?</h4>, <h4>5. How do I prove something is a sup?</h4>, <h4>24. What is Cauchyness good for?</h4>).
          - NEVER use <h3> inside the page content.
          - NEVER separate a number from its title (e.g. NEVER output <p>24.</p><h4>Title</h4>; ALWAYS write <h4>24. Title</h4>).
          - Use <h5> for sub-headings, sub-methods, or secondary step headings (e.g. <h5>Sequential Option:</h5>, <h5>\\( \\epsilon - \\delta \\) Option:</h5>).
          - Every paragraph or explanation MUST be wrapped in a <p>...</p> tag (never leave bare, unwrapped text).
          - For lists of items, use <ul><li>...</li></ul> or <ol><li>...</li></ol>.

          MATH RENDERING (EXTREMELY IMPORTANT):
          - Use proper MathJax delimiters: \\( inline math \\) and \\[ display math \\].
          - NEVER use single dollar signs ($) or double dollar signs ($$) for math.
          - If a formula is on its own line in the notes, use \\[ ... \\].
          - Ensure all mathematical symbols, sub/superscripts, integrals, Greek letters, and equations are captured with 100% LaTeX precision.

          ANNOTATIONS & MARGIN NOTES (NATURAL UNBOXED FLOW):
          - If the notes contain handwritten annotations, margin comments, instructor remarks, student additions, or corrections:
            * Transcribe them naturally as inline text within standard <p> paragraphs.
            * Use bold inline labeling to clearly denote the note type (e.g. <p><strong>Note:</strong> [text]</p>, <p><strong>Margin Note:</strong> [text]</p>, <p><strong>Correction:</strong> [text]</p>, <p><strong>Instructor Remark:</strong> [text]</p>).
            * NEVER wrap notes in <aside> or colored callout containers.
            * Flow them naturally where they appear in the original notes.

          DIAGRAM PLACEMENT (MANDATORY): 
          I have manually identified ${selections.length} diagrams on this page at the following normalized coordinates [ymin, xmin, ymax, xmax] (0-1000):
          ${selections.map((s, idx) => `diag-${idx}: [${s.bounds.ymin}, ${s.bounds.xmin}, ${s.bounds.ymax}, ${s.bounds.xmax}] ${s.alt ? `(User Provided Alt: ${s.alt})` : ''}`).join('\n')}

          DIAGRAMS VS ANNOTATIONS MANDATE:
          - Only crop and place <diagram-placeholder> for the identified diagrams (graphs, plots, sketches, flowcharts).
          - Handwritten text, margin notes, callout arrows, and instructor remarks are ANNOTATIONS, NOT diagrams, and MUST be transcribed as standard inline text.

          In the HTML output, you MUST place a special tag <diagram-placeholder id="diag-N" ymin="Y1" xmin="X1" ymax="Y2" xmax="X2" alt="Detailed description of the diagram"></diagram-placeholder> exactly where each diagram appears in the notes.
          Use the IDs provided (diag-0, diag-1, etc.) and the coordinates I gave you.
          
          ALT TEXT GUIDELINES (CRITICAL FOR ACCESSIBILITY):
          - MANDATORY: The 'alt' attribute MUST NOT be empty. You MUST provide a comprehensive, high-fidelity description for every diagram.
          - If a 'User Provided Alt' is given, use it as a starting point but expand it into a full technical description.
          - If NO 'User Provided Alt' is given, generate a complete description from scratch based on the visual content explaining axes, trends, labels, formulas, and connections.
          - Do NOT create a separate <div class="visual-desc"> for diagrams with a <diagram-placeholder>; the description belongs in the 'alt' attribute.

          Return ONLY the clean HTML chunk. Do not include markdown code fences (\`\`\`html) or wrapper <div class="page-content">.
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

/** Second-pass WCAG cleanup of a converted page (Quality mode). */
export const buildWcagCleanupPrompt = (html: string, pageNumber: number): string => `
    You are an accessibility and document structure expert specializing in WCAG 2.2 Level AA compliance for handwritten academic notes.
    
    TASK: Clean up the following HTML transcription of handwritten lecture notes to ensure full WCAG 2.2 AA compliance, preserve all numbering and headings, and maintain a clean semantic notes structure without boxes.
    
    CURRENT HTML (Page ${pageNumber}):
    ${html}
    
    CRITICAL RULES:
    1. PRESERVE ALL NUMBERINGS & HEADINGS (DO NOT MISS OR DROP ANY NUMBER):
       - Maintain all numbered questions, section numbers, theorem numbers, exercise numbers, and list markers (e.g. 1., 2., 24., Q1., Question 3, (a), (b), (i), (ii), Case 1, Step 1).
       - Never drop numbers or convert numbered headings into generic unnumbered paragraphs.
    2. UNIFORM SEMANTIC HEADING STRUCTURE:
       - Ensure all primary numbered questions, main topics, and major section titles use <h4> with their numbers intact (e.g. <h4>1. Title</h4>, <h4>5. How do I prove something is a sup?</h4>, <h4>24. What is Cauchyness good for?</h4>, <h4>Theorem 2.1: Bolzano-Weierstrass</h4>).
       - NEVER use <h3> inside page content (h3 is reserved for the outer page divider).
       - Sub-headings, sub-methods, cases, or step headings MUST use <h5> (e.g. <h5>(a) Algebraic Method</h5>, <h5>Case 1: When \\( x \\ge 0 \\)</h5>, <h5>Step 1: Base Case</h5>).
       - NEVER split a number into a <p> tag before an <h4> (e.g. fix <p>24.</p><h4>Title</h4> into <h4>24. Title</h4>).
    3. NO BOXES OR CALLOUT CONTAINERS:
       - Remove all colored callout containers (<div class="definition">, <div class="theorem">, <div class="example">, <div class="important">, <div class="warning">, <div class="solution">, <div class="steps">).
       - Unwrap their content into clean standard semantic HTML: <h4>, <h5>, <h6>, <p>, <ul>, <ol>, <table>.
       - Use inline bold labeling for definitions/notes/solutions: <p><strong>Definition 1:</strong> ...</p>, <p><strong>Solution:</strong> ...</p>.
    4. ORDERED & UNORDERED LISTS:
       - For sequential steps, algorithms, or numbered points, use <ol><li>...</li></ol>.
       - For bullet points, use <ul><li>...</li></ul>.
    5. PARAGRAPH WRAPPING: Ensure every block of explanatory text is enclosed in a <p> tag.
    6. MATH DELIMITERS: Ensure all math uses MathJax \\( inline \\) and \\[ display \\]. NEVER use single or double dollar signs.
    7. PRESERVE DIAGRAMS: Do NOT remove or modify <diagram-placeholder> tags. Ensure their 'id' and 'alt' attributes remain intact.
    8. UNBOXED NOTES & REMARKS:
       - Ensure annotations, notes, and margin remarks flow naturally as standard <p> text with bold labels (e.g. <p><strong>Note:</strong> ...</p>).
       - Do NOT use <aside> or arbitrary callout boxes.
    
    INSTRUCTIONS:
    - Return ONLY the cleaned HTML.
    - Do not include markdown code blocks or explanations.
  `;

/** "Request AI Changes" applied to one page's HTML. */
export const buildApplyChangesPrompt = (userRequest: string, html: string): string => `
          You are an expert academic editor specializing in clean semantic HTML and WCAG 2.2 AA accessibility for handwritten lecture notes.
          
          USER REQUEST: "${userRequest}"
          
          CURRENT HTML CONTENT:
          ${html}
          
          INSTRUCTIONS:
          1. Apply the user's request precisely while preserving the overall notes structure.
          2. PRESERVE ALL NUMBERINGS & HEADINGS: Never drop question numbers, section numbers, theorem indices, or list numbers (e.g. 1., 2., 24., Q1., (a), Step 1, Case 1).
          3. UNIFORM HEADING HIERARCHY:
             - Use <h4> with numbers for all primary topics, theorems, and questions (e.g. <h4>24. What is Cauchyness good for?</h4>, <h4>Theorem 2.1: ...</h4>).
             - NEVER use <h3> inside page content.
             - NEVER separate numbers into a <p> tag before <h4> (e.g. avoid <p>24.</p><h4>Title</h4>).
             - Use <h5> for sub-headings, sub-methods, cases, or step headers (e.g. <h5>(a) Algebraic Solution</h5>, <h5>Case 1: ...</h5>).
          4. NO BOXES: Never wrap content in colored box containers (<div class="definition">, <div class="theorem">, <div class="example">, etc.). Use clean semantic HTML tags (<h4>, <h5>, <h6>, <p>, <ul>, <ol>, <table>).
          5. PRESERVE DIAGRAMS: DO NOT remove or modify any <diagram-placeholder> tags unless specifically requested.
          6. MATHJAX PRECISION: Preserve all MathJax formatting (\\( inline \\) and \\[ display \\]).
          7. UNBOXED NOTES: Ensure annotations, notes, and remarks flow naturally as standard <p> text with bold labels without <aside> or callout containers.
          8. Return ONLY the updated HTML content. Do not include markdown code blocks.
        `;

/** "Refine with AI" in the manual HTML editor modal. */
export const buildHtmlRefinePrompt = (html: string): string => `
                            You are an expert academic editor specializing in clean semantic HTML and WCAG 2.2 AA accessibility for handwritten lecture notes.
                            
                            TASK: Clean up and refine the HTML structure while maintaining all content, formulas, numberings, and notes structure.
                            
                            CURRENT HTML:
                            ${html}
                            
                            INSTRUCTIONS:
                            1. PRESERVE ALL NUMBERINGS & HEADINGS: Maintain all question numbers, section numbers, theorem labels, and list numbers (e.g. 1., 2., 24., Q1., (a), Step 1).
                            2. UNIFORM HEADING STRUCTURE: Use <h4> for primary topics/questions/theorems with numbers included, and <h5> for sub-headings/steps/cases. Never use <h3> inside page content.
                            3. NO BOXES: Never wrap content in colored box containers (<div class="definition">, <div class="theorem">, etc.). Use clean semantic HTML tags (<h4>, <h5>, <h6>, <p>, <ul>, <ol>, <table>).
                            4. Preserve all MathJax formatting (\\( inline \\) and \\[ display \\]) and diagram placeholders (<diagram-placeholder>).
                            5. Return ONLY the cleaned HTML without markdown code fences.
                          `;
