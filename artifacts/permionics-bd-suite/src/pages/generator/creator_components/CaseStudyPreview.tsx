import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CaseStudyData, PhotoConfig, Palette, formatSectorDefault, parseWaterRows, serializeWaterRows, WaterQualityRow } from "../creator_types";
import logoUrl from "@assets/logo_white.png";

/**
 * Standard Permionics case study: always two A4 pages, fixed headings and order.
 *
 * Page 1  sidebar: Fast facts, Technologies used
 *         main:    Introduction, The challenge, The technical solution,
 *                  Process flow and water balance
 * Page 2  sidebar: Built for steady operation, Value, Where it fits, For more information
 *         main:    Before and after, Feed water, Performance, Where the water goes,
 *                  Conclusion + image space
 */

interface Props {
  data: CaseStudyData;
  palette: Palette;
  editable?: boolean;
  onChange?: (data: CaseStudyData) => void;
}

// A4 at 96 dpi. The PDF export cuts the preview at .cs-page-break, so each page must be exactly this tall.
const PAGE_W = 794;
const PAGE_H = 1123;
const SIDEBAR_W = 189;
const MIN_SCALE = 0.76;
const GREEN = "#0b7a4b";
const ORANGE = "#b4531a";

const DEFAULT_CFG: PhotoConfig = { height: 140, fit: "cover", position: "center" };

function lines(text?: string): string[] {
  if (!text) return [];
  return String(text).split("\n").map((l) => l.trim()).filter(Boolean);
}

function toNumber(value?: string): number | null {
  const m = String(value ?? "").replace(/,/g, "").match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function highlightTitle(title: string, highlight: string, highlightColor: string) {
  if (!highlight || !title.startsWith(highlight)) return <>{title}</>;
  return <><span style={{ color: highlightColor }}>{highlight}</span>{title.slice(highlight.length)}</>;
}

/** Feed, treated and reject flow, read from the "flow" row of the water table. */
function getWaterBalance(rows: WaterQualityRow[]) {
  const row = rows.find((r) => /flow|volume/i.test(r.parameter));
  const feed = toNumber(row?.feed);
  const treated = toNumber(row?.treated);
  if (!row || !feed || treated === null || treated <= 0 || treated > feed) return null;
  const recovery = Math.round((treated / feed) * 100);
  return { unit: row.unit, feed, treated, reject: Number((feed - treated).toFixed(2)), recovery };
}

/** Finds the largest text scale at which a page fits A4. Runs again whenever the content changes. */
function useFitScale(content: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [fontsReady, setFontsReady] = useState(false);

  useEffect(() => {
    let active = true;
    document.fonts?.ready.then(() => active && setFontsReady(true));
    return () => { active = false; };
  }, []);

  useLayoutEffect(() => { setScale(1); }, [content, fontsReady]);

  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const tooTall = el.scrollHeight > PAGE_H + 1;
    if (tooTall && scale > MIN_SCALE) setScale(Math.max(MIN_SCALE, Number((scale - 0.02).toFixed(2))));
    else setOverflows(tooTall);
  }, [content, fontsReady, scale]);

  return { ref, scale, overflows };
}

function Photo({ src, caption, cfg = DEFAULT_CFG, placeholder, palette, scale, fill = false }: {
  src: string | null; caption?: string; cfg?: PhotoConfig; placeholder: string;
  palette: Palette; scale: number; fill?: boolean;
}) {
  const { primary, accent, light, lightBorder } = palette;
  // --cs-h keeps the height in direct print, where index.css resets the height of every div.
  const height = fill ? "150px" : `${cfg.height}px`;
  const size: React.CSSProperties & Record<"--cs-h", string> = { ...(fill ? { flex: `1 0 ${height}` } : { height }), "--cs-h": height };
  return (
    <div style={{ border: `1px solid ${lightBorder}`, borderRadius: "2px", overflow: "hidden", display: "flex", flexDirection: "column", height: fill ? "100%" : undefined }}>
      {src ? (
        // A background is used because html2canvas (PDF and image export) ignores object-fit and would stretch an <img>.
        <div
          className="cs-fixed-height"
          role="img"
          aria-label={caption || placeholder}
          style={{
            ...size,
            backgroundImage: `url("${src}")`,
            backgroundSize: cfg.fit === "fill" ? "100% 100%" : cfg.fit,
            backgroundPosition: cfg.position,
            backgroundRepeat: "no-repeat",
            backgroundColor: "#fff",
          }}
        />
      ) : (
        <div className="cs-fixed-height" style={{ ...size, background: light, border: `1px dashed ${accent}`, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: "8px", fontSize: "8pt", color: primary }}>
          {placeholder}
        </div>
      )}
      {src && caption && (
        <div style={{ background: light, padding: "4px 7px", fontSize: `${7.2 * scale}pt`, color: primary, lineHeight: 1.35 }}>{caption}</div>
      )}
    </div>
  );
}

function FlowBox({ text, kind, palette }: { text: string; kind: "feed" | "stage" | "product"; palette: Palette }) {
  const [title, ...details] = text.split("|").map((t) => t.trim());
  const look = {
    feed: { background: palette.light, color: palette.primary, border: `1px solid ${palette.accent}` },
    stage: { background: palette.primary, color: "#fff", border: `1px solid ${palette.primary}` },
    product: { background: GREEN, color: "#fff", border: `1px solid ${GREEN}` },
  }[kind];
  return (
    <div style={{ ...look, flex: 1, minWidth: 0, borderRadius: "4px", padding: "7px 5px", textAlign: "center", display: "flex", flexDirection: "column", justifyContent: "center" }}>
      <div style={{ fontSize: "8pt", fontWeight: 700, lineHeight: 1.25 }}>{title}</div>
      {details.filter(Boolean).map((d, i) => <div key={i} style={{ fontSize: "7pt", lineHeight: 1.35 }}>{d}</div>)}
    </div>
  );
}

type EditableField = keyof CaseStudyData;

export function CaseStudyPreview({ data, palette, editable = false, onChange }: Props) {
  const { primary, accent, light, lightBorder, highlight, headerCat, headerSub, sidebarBullet } = palette;
  const page1 = useFitScale(data);
  const page2 = useFitScale(data);
  const waterRows = parseWaterRows(data.waterData);
  const balance = getWaterBalance(waterRows);
  const isDesign = data.figuresBasis === "design";

  const editField = (field: EditableField, value: string) => {
    if (onChange) onChange({ ...data, [field]: value });
  };

  const handleWaterCellBlur = (rowIndex: number, col: keyof WaterQualityRow, newVal: string) => {
    const updated = [...waterRows];
    if (!updated[rowIndex]) return;
    updated[rowIndex] = { ...updated[rowIndex], [col]: newVal.trim() };
    editField("waterData", serializeWaterRows(updated));
  };

  const handleAddWaterRow = () => {
    const updated = [...waterRows, { parameter: "New Parameter", unit: "ppm", feed: "0", treated: "0" }];
    editField("waterData", serializeWaterRows(updated));
  };

  const handleDeleteWaterRow = (rowIndex: number) => {
    const updated = waterRows.filter((_, idx) => idx !== rowIndex);
    editField("waterData", serializeWaterRows(updated));
  };

  function EditText({
    field,
    value,
    style,
    multiline = false,
  }: {
    field: EditableField;
    value: string;
    style?: React.CSSProperties;
    multiline?: boolean;
  }) {
    if (!editable) {
      return <span style={style}>{value}</span>;
    }
    return (
      <span
        contentEditable
        suppressContentEditableWarning
        className="cs-editable-text"
        style={{ ...style, display: "inline-block", minWidth: "20px", cursor: "text" }}
        onBlur={(e: React.FocusEvent<HTMLSpanElement>) => {
          editField(field, e.currentTarget.innerText);
        }}
        onKeyDown={(e: React.KeyboardEvent<HTMLSpanElement>) => {
          if (!multiline && e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      >
        {value}
      </span>
    );
  }

  const waterCell = (row: WaterQualityRow, i: number, col: keyof WaterQualityRow) =>
    editable ? (
      <span
        contentEditable
        suppressContentEditableWarning
        className="cs-editable-text"
        style={{ display: "inline-block", minWidth: "20px", cursor: "text" }}
        onBlur={(e) => handleWaterCellBlur(i, col, e.currentTarget.innerText)}
      >
        {row[col]}
      </span>
    ) : row[col];

  // ---- Shared building blocks -------------------------------------------------

  const heading = (text: string, k: number) => (
    <div style={{ fontSize: `${10.5 * k}pt`, fontWeight: 700, color: accent, borderBottom: `1.5px solid ${accent}`, paddingBottom: "3px", marginBottom: "7px" }}>{text}</div>
  );

  const sideSection = (title: string, body: React.ReactNode, k: number) => (
    <div style={{ marginBottom: "18px" }}>
      <div style={{ fontSize: `${8.6 * k}pt`, fontWeight: 700, color: primary, borderBottom: `1px solid ${accent}`, paddingBottom: "3px", marginBottom: "7px" }}>{title}</div>
      <div style={{ fontSize: `${8 * k}pt`, color: "#222", lineHeight: 1.42 }}>{body}</div>
    </div>
  );

  const bullets = (items: string[]) => items.map((text, i) => (
    <div key={i} style={{ display: "flex", marginBottom: "4px" }}>
      <span style={{ width: "12px", flexShrink: 0, color: sidebarBullet, fontWeight: 700 }}>•</span><span>{text}</span>
    </div>
  ));

  const para = (k: number): React.CSSProperties => ({ fontSize: `${8.8 * k}pt`, lineHeight: 1.45, color: "#222", margin: "0 0 6px" });
  const th = (k: number): React.CSSProperties => ({ padding: "5px 8px", textAlign: "left", fontWeight: 600, fontSize: `${8.3 * k}pt`, background: primary, color: "#fff" });
  const td = (k: number, i: number): React.CSSProperties => ({ padding: "5px 8px", borderBottom: `1px solid ${lightBorder}`, fontSize: `${8.3 * k}pt`, color: "#222", background: i % 2 ? light : "#fff" });
  const nameCell: React.CSSProperties = { fontWeight: 600, color: primary };

  const pageStyle: React.CSSProperties = { width: `${PAGE_W}px`, minHeight: `${PAGE_H}px`, display: "flex", flexDirection: "column", background: "#fff" };
  const sidebarStyle: React.CSSProperties = { width: `${SIDEBAR_W}px`, flexShrink: 0, boxSizing: "border-box", background: light, padding: "20px 17px" };
  const mainStyle: React.CSSProperties = { flex: 1, minWidth: 0, boxSizing: "border-box", padding: "18px 30px 14px", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "10px" };

  const footer = (page: number) => (
    <div style={{ background: primary, color: "#fff", fontSize: "7pt", height: "36px", flexShrink: 0, boxSizing: "border-box", padding: "0 30px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
      <span>© {new Date().getFullYear()} {data.companyName} | Creating Sustainable Environment for Industries and Society</span>
      <span>{data.website} &nbsp; {page}/2</span>
    </div>
  );

  const tooLong = (page: number) => editable && (
    <div className="print-hide" data-html2canvas-ignore="true" style={{ background: "#fef2f2", color: "#b91c1c", fontSize: "9pt", fontWeight: 600, padding: "6px 30px" }}>
      Page {page} has too much text for one A4 page. Please shorten it or reduce the photo height.
    </div>
  );

  // ---- Content ----------------------------------------------------------------

  const facts = (data.siteInfoFields || [
    { id: "location", label: "Location", value: data.location || "", visible: true },
    { id: "sector", label: "Industry", value: formatSectorDefault(data.sector), visible: true },
    { id: "application", label: "Application", value: data.application || "", visible: true },
    { id: "capacity", label: "Capacity", value: data.capacity || "", visible: true },
    { id: "clientName", label: "Client", value: data.clientName || "", visible: true },
  ]).filter((f) => f.visible !== false && f.value);
  if ((data.showDelivery ?? true) && data.delivery && !facts.some((f) => /delivery/i.test(f.label))) {
    facts.push({ id: "delivery", label: data.deliveryLabel || "Delivery", value: data.delivery, visible: true });
  }

  const subTitle = [data.capacity, data.application, data.clientName, data.location].filter(Boolean).join(" · ");

  // The flow strip uses the project's own steps. Without them it shows feed, system and product from the water table.
  const tds = waterRows.find((r) => /dissolved solids|tds/i.test(r.parameter));
  const flowSteps = lines(data.flowSteps).length >= 2 ? lines(data.flowSteps) : [
    ["Feed water", balance && `${balance.feed} ${balance.unit}`, tds?.feed && `${tds.feed} ${tds.unit} TDS`].filter(Boolean).join("|"),
    ["Treatment system", data.application].filter(Boolean).join("|"),
    ["Treated water", balance && `${balance.treated} ${balance.unit}`, tds?.treated && `${tds.treated} ${tds.unit} TDS`].filter(Boolean).join("|"),
  ];

  const feedRows = waterRows.filter((r) => r.feed && !/flow|volume/i.test(r.parameter));
  const feedPairs = Array.from({ length: Math.ceil(feedRows.length / 2) }, (_, i) => [feedRows[i], feedRows[i + Math.ceil(feedRows.length / 2)]]);
  const withUnit = (r?: WaterQualityRow) => (r ? `${r.feed}${/^[-—–]?$/.test(r.unit) ? "" : ` ${r.unit}`}` : "");

  const cards = (data.cards || []).filter((c) => c && c.number).slice(0, 4);

  const k1 = page1.scale;
  const k2 = page2.scale;

  return (
    <div id="cs-root" style={{ fontFamily: "Inter, 'Open Sans', Arial, sans-serif", color: "#222", background: "#fff", width: `${PAGE_W}px`, margin: "0 auto" }}>

      {/* ============================== PAGE 1 ============================== */}
      <div ref={page1.ref} className="cs-page" style={pageStyle}>
        <div style={{ display: "flex", color: "#fff", flexShrink: 0 }}>
          <div style={{ width: `${SIDEBAR_W}px`, background: primary, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <img id="cs-logo" src={logoUrl} alt="Permionics" style={{ width: "148px", display: "block" }} />
          </div>
          <div style={{ flex: 1, background: accent, padding: "17px 30px" }}>
            <div style={{ fontSize: "7.6pt", letterSpacing: "1px", textTransform: "uppercase", color: headerCat }}>
              <EditText field="categoryLabel" value={data.categoryLabel} />
            </div>
            <div style={{ fontSize: "16.5pt", fontWeight: 700, lineHeight: 1.2, margin: "5px 0" }}>
              {highlightTitle(data.csTitle || "Case study title", data.titleHL, highlight)}
            </div>
            <div style={{ fontSize: "8.8pt", lineHeight: 1.35, color: headerSub }}>{subTitle}</div>
          </div>
        </div>
        {page1.overflows && tooLong(1)}

        <div style={{ display: "flex", flex: 1 }}>
          <div style={sidebarStyle}>
            {sideSection("Fast facts", facts.map((f) => (
              <div key={f.id} style={{ marginBottom: "8px" }}>
                <div style={{ fontWeight: 700, color: accent, fontSize: `${7.6 * k1}pt` }}>{f.label.replace(/:\s*$/, "")}</div>
                <div>{f.value}</div>
              </div>
            )), k1)}
            {(data.showTech ?? true) && sideSection("Technologies used", bullets(lines(data.techList)), k1)}
          </div>

          <div style={mainStyle}>
            <div>
              {heading("Introduction", k1)}
              <div style={{ display: "flex", gap: "18px", alignItems: "flex-start" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {String(data.intro || "").split("\n\n").map((text, i) => (
                    <p key={i} style={para(k1)}>
                      {editable ? (
                        <span
                          contentEditable
                          suppressContentEditableWarning
                          className="cs-editable-text"
                          style={{ display: "block" }}
                          onBlur={(e) => {
                            const parts = String(data.intro || "").split("\n\n");
                            parts[i] = e.currentTarget.innerText;
                            editField("intro", parts.join("\n\n"));
                          }}
                        >
                          {text}
                        </span>
                      ) : text}
                    </p>
                  ))}
                </div>
                <div style={{ width: "182px", flexShrink: 0 }}>
                  <Photo src={data.plantImg} caption={data.plantCap} cfg={data.plantImgCfg} placeholder="Client site photo" palette={palette} scale={k1} />
                </div>
              </div>
            </div>

            <div>
              {heading("The challenge", k1)}
              {(["challengeProblem", "challengeLimits"] as const).map((field) => data[field] && (
                <p key={field} style={para(k1)}><EditText field={field} value={data[field]} multiline /></p>
              ))}
            </div>

            <div>
              {heading("The technical solution", k1)}
              <div style={{ display: "flex", gap: "18px", alignItems: "flex-start" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {(["solDesign", "solAuto", "solBOO"] as const).map((field) => data[field] && (
                    <p key={field} style={para(k1)}><EditText field={field} value={data[field]} multiline /></p>
                  ))}
                </div>
                <div style={{ width: "219px", flexShrink: 0 }}>
                  <Photo src={data.handshakeImg} caption={data.handshakeCap} cfg={data.handshakeImgCfg} placeholder="Plant or skid photo" palette={palette} scale={k1} />
                </div>
              </div>
            </div>

            <div>
              {heading(isDesign ? "Process flow and design water balance" : "Process flow and water balance", k1)}
              <div style={{ display: "flex", alignItems: "stretch" }}>
                {flowSteps.map((step, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "stretch", flex: 1, minWidth: 0 }}>
                    {i > 0 && <div style={{ alignSelf: "center", width: "20px", textAlign: "center", color: accent, fontSize: "11pt", fontWeight: 700 }}>→</div>}
                    <FlowBox text={step} kind={i === 0 ? "feed" : i === flowSteps.length - 1 ? "product" : "stage"} palette={palette} />
                  </div>
                ))}
              </div>
              {(data.flowReject || balance) && (
                <div style={{ marginTop: "7px", fontSize: "7.5pt", color: ORANGE, border: `1px solid ${ORANGE}`, background: "#fbeee6", borderRadius: "4px", padding: "4px 8px", textAlign: "center" }}>
                  <strong>Reject:</strong> {data.flowReject || `${balance!.reject} ${balance!.unit}`}
                </div>
              )}
            </div>
          </div>
        </div>
        {footer(1)}
      </div>

      {/* The PDF export and direct print both cut here */}
      <div className="cs-page-break" style={{ height: 0 }} />

      {/* ============================== PAGE 2 ============================== */}
      <div ref={page2.ref} className="cs-page" style={pageStyle}>
        <div style={{ background: primary, color: "#fff", padding: "14px 30px", display: "flex", justifyContent: "space-between", gap: "20px", fontSize: "8.4pt", flexShrink: 0 }}>
          <strong>{data.csTitle}</strong>
          <span style={{ whiteSpace: "nowrap" }}>{data.categoryLabel}</span>
        </div>
        {page2.overflows && tooLong(2)}

        <div style={{ display: "flex", flex: 1 }}>
          <div style={sidebarStyle}>
            {sideSection("Built for steady operation", bullets(lines(data.perfStab)), k2)}
            {sideSection(isDesign ? "Value by design" : "Value delivered", bullets(lines(data.valueDel)), k2)}
            {lines(data.whereFits).length > 0 && sideSection("Where it fits", bullets(lines(data.whereFits)), k2)}
            {sideSection("For more information", <><strong>{data.companyName}</strong><br />{data.website}</>, k2)}
          </div>

          <div style={mainStyle}>
            {(waterRows.length > 0 || editable) && <div>
              {heading("Before and after", k2)}
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    {["Parameter", "Unit", isDesign ? "Feed (design)" : "Feed", isDesign ? "Treated water (design)" : "Treated water"].map((h) => <th key={h} style={th(k2)}>{h}</th>)}
                    {editable && <th className="print-hide" data-html2canvas-ignore="true" style={{ ...th(k2), width: "24px" }} />}
                  </tr>
                </thead>
                <tbody>
                  {waterRows.map((row, i) => (
                    <tr key={i}>
                      <td style={{ ...td(k2, i), ...nameCell }}>{waterCell(row, i, "parameter")}</td>
                      <td style={td(k2, i)}>{waterCell(row, i, "unit")}</td>
                      <td style={td(k2, i)}>{waterCell(row, i, "feed")}</td>
                      <td style={{ ...td(k2, i), color: GREEN, fontWeight: 700 }}>{waterCell(row, i, "treated")}</td>
                      {editable && (
                        <td className="print-hide" data-html2canvas-ignore="true" style={{ ...td(k2, i), padding: "0 4px", textAlign: "center" }}>
                          <button type="button" onClick={() => handleDeleteWaterRow(i)} title="Delete parameter row" style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontWeight: 700 }}>×</button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {editable && (
                <button type="button" className="print-hide" data-html2canvas-ignore="true" onClick={handleAddWaterRow} style={{ marginTop: "4px", fontSize: "7.5pt", fontWeight: 600, color: primary, background: light, border: `1px dashed ${primary}`, borderRadius: "4px", padding: "3px 10px", cursor: "pointer" }}>
                  + Add parameter row
                </button>
              )}
            </div>}

            {feedPairs.length > 0 && (
              <div>
                {heading(isDesign ? "Design feed water" : "Feed water", k2)}
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr>{["Parameter", "Value", "Parameter", "Value"].map((h, i) => <th key={i} style={th(k2)}>{h}</th>)}</tr></thead>
                  <tbody>
                    {feedPairs.map(([a, b], i) => (
                      <tr key={i}>
                        <td style={{ ...td(k2, i), ...nameCell }}>{a.parameter}</td>
                        <td style={td(k2, i)}>{withUnit(a)}</td>
                        <td style={{ ...td(k2, i), ...nameCell }}>{b?.parameter}</td>
                        <td style={td(k2, i)}>{withUnit(b)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {cards.length > 0 && <div>
              {heading(isDesign ? "Design performance" : "Performance", k2)}
              <div style={{ display: "flex", gap: "11px" }}>
                {cards.map((card, i) => (
                  <div key={i} style={{ flex: 1, minWidth: 0, border: `1px solid ${accent}`, borderRadius: "4px", padding: "11px 5px", textAlign: "center" }}>
                    <div style={{ fontSize: `${17 * k2}pt`, fontWeight: 700, color: accent, lineHeight: 1.2 }}>{card.number}</div>
                    {lines(card.label).map((l, j) => <div key={j} style={{ fontSize: "7pt", lineHeight: 1.35 }}>{l}</div>)}
                  </div>
                ))}
              </div>
              {isDesign && <div style={{ fontSize: "7.6pt", color: "#555", marginTop: "4px" }}>All plant performance figures in this case study are design values.</div>}
            </div>}

            {balance && (
              <div>
                {heading(`Where each day's ${balance.feed} ${balance.unit} goes`, k2)}
                <div className="cs-fixed-height" style={{ "--cs-h": "38px", display: "flex", gap: "2px", height: "38px", color: "#fff", fontSize: "8.4pt", fontWeight: 600 } as React.CSSProperties}>
                  <div style={{ flex: balance.treated, background: GREEN, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    {balance.treated} {balance.unit} to reuse ({balance.recovery}%)
                  </div>
                  {balance.reject > 0 && (
                    <div style={{ flex: balance.reject, minWidth: "88px", background: ORANGE, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      {balance.reject} {balance.unit} ({100 - balance.recovery}%)
                    </div>
                  )}
                </div>
                <div style={{ fontSize: "7.6pt", color: "#555", marginTop: "4px" }}>Green: treated water. Orange: reject.</div>
              </div>
            )}

            <div style={{ display: "flex", gap: "15px", alignItems: "stretch" }}>
              <div style={{ flex: 1, minWidth: 0, background: primary, color: "#fff", borderRadius: "4px", padding: "14px 18px" }}>
                <div style={{ fontSize: `${10.5 * k2}pt`, fontWeight: 700, color: highlight, marginBottom: "5px" }}>Conclusion</div>
                <div style={{ fontSize: `${8.8 * k2}pt`, lineHeight: 1.5 }}><EditText field="conclusions" value={data.conclusions} multiline /></div>
              </div>
              <div style={{ width: "189px", flexShrink: 0, minHeight: "225px" }}>
                <Photo src={data.beakersImg} caption={data.beakersCap} cfg={data.beakersImgCfg} placeholder="Performance certificate or trial photo" palette={palette} scale={k2} fill />
              </div>
            </div>
          </div>
        </div>
        {footer(2)}
      </div>
    </div>
  );
}
