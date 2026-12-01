/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/** Shared stylesheet for the exported document and the in-app previews. */

import type { StylingOptions } from './types.ts';

export const getTemplateCss = (options: StylingOptions) => `
    :root {
        --primary-color: ${options.primaryColor};
        --content-max-width: ${options.contentMaxWidth};
    }

    body {
        font-family: ${options.fontFamily};
        line-height: ${options.lineHeight};
        font-size: ${options.fontSize};
        margin: 0;
        padding: 0;
        background-color: #f8f9fa;
        color: #212529;
        min-height: 100vh;
    }

    .main-wrapper {
        width: 100%;
        min-height: 100vh;
        display: flex;
        flex-direction: column;
    }

    main {
        max-width: var(--content-max-width);
        margin: 0 auto;
        padding: 60px 40px;
        background-color: white;
        box-shadow: 0 0 20px rgba(0,0,0,0.05);
        min-height: 100vh;
        width: 100%;
        box-sizing: border-box;
    }

    .doc-header {
        margin-bottom: 50px;
        padding-bottom: 30px;
        border-bottom: 2px solid #eee;
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
    }

    .download-original-btn {
        background-color: var(--primary-color);
        color: white;
        padding: 10px 20px;
        border-radius: 8px;
        text-decoration: none;
        font-weight: 600;
        font-size: 0.9rem;
        transition: all 0.2s ease;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        border: none;
        cursor: pointer;
    }

    .download-original-btn:hover {
        background-color: #2980b9;
        transform: translateY(-2px);
        box-shadow: 0 4px 12px rgba(52, 152, 219, 0.3);
    }

    .doc-title {
        font-size: 2.5rem;
        color: #2c3e50;
        margin: 0;
        line-height: 1.2;
    }

    @media (max-width: 1024px) {
        main {
            padding: 30px 20px;
        }
    }
    
    h3 { 
        color: #1e293b; 
        border-bottom: 2px solid var(--primary-color); 
        padding-bottom: 8px;
        margin-top: 35px;
        margin-bottom: 15px;
        font-size: 1.4em;
        font-weight: 700;
    }
    h4 { 
        color: #1e293b; 
        border-left: 4px solid var(--primary-color);
        padding-left: 14px;
        margin-top: 30px;
        margin-bottom: 14px;
        font-size: 1.22em;
        font-weight: 700;
        line-height: 1.45;
    }
    h5 { 
        color: #334155; 
        border-left: 2px solid #94a3b8;
        padding-left: 10px;
        font-size: 1.08em;
        font-weight: 600;
        margin-top: 22px;
        margin-bottom: 10px;
        line-height: 1.4;
    }
    h6 {
        color: #475569;
        font-size: 1em;
        font-weight: 600;
        font-style: italic;
        margin-top: 16px;
        margin-bottom: 8px;
    }
    
    p {
        margin: 12px 0;
        line-height: 1.7;
        color: #334155;
    }

    ul, ol {
        margin: 12px 0 12px 28px;
        padding: 0;
        color: #334155;
        line-height: 1.7;
    }

    li {
        margin-bottom: 8px;
        padding-left: 4px;
    }

    ol ol, ul ol {
        list-style-type: lower-alpha;
        margin-top: 6px;
        margin-bottom: 6px;
    }

    ol ol ol, ul ol ol {
        list-style-type: lower-roman;
    }

    blockquote {
        border-left: 3px solid #cbd5e1;
        padding: 8px 16px;
        margin: 16px 0;
        color: #475569;
        font-style: italic;
        background-color: #f8fafc;
        border-radius: 0 4px 4px 0;
    }

    /* Unboxed reset styles for backward compatibility - no colored border boxes */
    .definition, .theorem, .example, .important, .warning, .steps, .solution {
        background: transparent;
        border: none;
        padding: 0;
        margin: 10px 0;
        border-radius: 0;
    }

    .side-by-side-container {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 40px;
        margin-bottom: 60px;
        align-items: start;
    }

    .side-by-side-image {
        position: sticky;
        top: 20px;
    }

    .side-by-side-image img {
        width: 100%;
        height: auto;
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.1);
    }

    @media (max-width: 768px) {
        .side-by-side-container {
            grid-template-columns: 1fr;
            gap: 20px;
        }
        .side-by-side-image {
            position: static;
        }
    }
    
    .visual-desc {
        background-color: #f8fafc;
        padding: 12px 16px;
        border-left: 3px solid #64748b;
        font-style: italic;
        margin: 16px 0;
        border-radius: 0 4px 4px 0;
        font-size: 0.9em;
        color: #475569;
    }

    .inline-diagram-container { margin: 35px 0; text-align: center; }
    .inline-diagram-container img { display: block; margin: 0 auto; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.08); border: 1px solid #e2e8f0; max-width: 100%; height: auto; }
    .inline-diagram-caption { margin-top: 10px; font-size: 0.88em; color: #64748b; font-style: italic; font-weight: 500; }
    
    .page-content {
        background-color: white;
        padding: 20px;
        border-radius: 8px;
        margin: 20px 0;
    }

    /* Wrapped (floated) figures never spill out of their page */
    .page-content::after {
        content: '';
        display: block;
        clear: both;
    }

    figure {
        margin: 20px 0;
        text-align: center;
    }

    figure img {
        border: 2px solid #dee2e6;
        box-shadow: 0 4px 6px rgba(0,0,0,0.1);
        max-width: 100%;
        height: auto;
        border-radius: 4px;
    }

    figcaption {
        margin-top: 10px;
        font-size: 0.9em;
        color: #6c757d;
    }

    /* Diagram figures cropped from the notes */
    figure.diagram {
        margin: 1.5em auto;
        max-width: 100%;
        box-sizing: border-box;
        text-align: center;
    }
    figure.diagram.align-left { margin: 1.5em auto 1.5em 0; }
    figure.diagram.align-right { margin: 1.5em 0 1.5em auto; }
    figure.diagram.wrap.align-left { float: left; margin: 0.3em 1.5em 1em 0; }
    figure.diagram.wrap.align-right { float: right; margin: 0.3em 0 1em 1.5em; }
    figure.diagram img {
        display: block;
        width: auto;
        max-width: 100%;
        height: auto;
        margin: 0 auto;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        box-shadow: 0 2px 8px rgba(0,0,0,0.08);
    }
    figure.diagram figcaption {
        margin-top: 0.5em;
        font-size: 0.9em;
        color: #4a5568;
        text-align: left;
    }
    figure.diagram .fig-title { display: block; font-weight: 600; color: #2d3748; }
    figure.diagram .fig-caption { display: block; }
    figure.diagram .fig-details { margin-top: 0.4em; }
    figure.diagram .fig-details summary { cursor: pointer; font-weight: 600; color: #4a5568; }
    figure.diagram .fig-desc { margin-top: 0.4em; line-height: 1.5; color: #2d3748; }

    /* Figures drawn side by side in the notes */
    .fig-row {
        display: flex;
        flex-wrap: wrap;
        gap: 1rem;
        align-items: flex-start;
        margin: 1.5em 0;
    }
    .fig-row > figure.diagram {
        flex: 1 1 0;
        min-width: 0;
        margin: 0;
    }

    @media (max-width: 640px) {
        figure.diagram {
            float: none !important;
            width: 100% !important;
            margin: 1.5em 0 !important;
        }
        .fig-row { display: block; }
        .fig-row > figure.diagram { margin: 1em 0 !important; }
    }

    hr {
        margin: 40px 0;
        border: none;
        border-top: 2px solid var(--primary-color);
    }
    
    table {
        border-collapse: collapse;
        width: 100%;
        margin: 15px 0;
    }
    th, td {
        border: 1px solid #dee2e6;
        padding: 12px;
        text-align: left;
    }
    th {
        background-color: #e9ecef;
        font-weight: bold;
    }
    tr:nth-child(even) {
        background-color: #f8f9fa;
    }
`;
