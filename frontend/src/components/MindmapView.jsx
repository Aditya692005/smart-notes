import { useEffect, useRef } from "react";
import { Transformer } from "markmap-lib";
import { Markmap } from "markmap-view";

const transformer = new Transformer();

// Draws an interactive mindmap (zoom, pan, click to fold) from a Markdown outline
function MindmapView({ markdown }) {
  const svgRef = useRef(null);

  useEffect(() => {
    const { root } = transformer.transform(markdown);
    const markmap = Markmap.create(svgRef.current, { autoFit: true }, root);
    return () => markmap.destroy();
  }, [markdown]);

  return (
    <div>
      <svg ref={svgRef} className="w-100 border rounded" style={{ height: "500px" }} />
      <p className="small text-muted mt-2 mb-0">
        Scroll to zoom, drag to move, click a circle to fold or unfold a branch.
      </p>
    </div>
  );
}

export default MindmapView;
