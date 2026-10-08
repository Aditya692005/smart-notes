import { useEffect, useRef } from "react";
import { Transformer } from "markmap-lib";
import { Markmap } from "markmap-view";
import { downloadFile, safeFileName } from "../utils/exportNote.js";

const transformer = new Transformer();

// Draws an interactive mindmap (zoom, pan, click to fold) from a Markdown outline
function MindmapView({ markdown, title }) {
  const svgRef = useRef(null);

  useEffect(() => {
    const { root } = transformer.transform(markdown);
    const markmap = Markmap.create(svgRef.current, { autoFit: true }, root);
    return () => markmap.destroy();
  }, [markdown]);

  // Saves the mindmap as it currently looks (zoom/folds included) as an SVG image
  function downloadSvg() {
    const svg = svgRef.current.cloneNode(true);
    const { width, height } = svgRef.current.getBoundingClientRect();
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    svg.setAttribute("width", Math.round(width));
    svg.setAttribute("height", Math.round(height));
    svg.setAttribute("style", "background: #fff");
    const content = new XMLSerializer().serializeToString(svg);
    downloadFile(`${safeFileName(title)} - mindmap.svg`, content, "image/svg+xml");
  }

  return (
    <div>
      <svg ref={svgRef} className="w-100 border rounded" style={{ height: "500px" }} />
      <div className="d-flex justify-content-between align-items-center mt-2">
        <p className="small text-muted mb-0">
          Scroll to zoom, drag to move, click a circle to fold or unfold a branch.
        </p>
        <button className="btn btn-outline-secondary btn-sm" onClick={downloadSvg}>
          Download image (SVG)
        </button>
      </div>
    </div>
  );
}

export default MindmapView;
