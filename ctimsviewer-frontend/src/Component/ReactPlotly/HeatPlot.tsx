import React, { useState, useMemo, useRef } from "react";
import Plot from "react-plotly.js";
import oncotreeMapping from "./oncotree_mapping_high.json";
import oncotreeHighColors from "./oncotree_high_colors.json";
import { MultiSelect } from "primereact/multiselect";
import { Dropdown } from "primereact/dropdown";
import "./PlotStyles.css";

interface DataItem {
  t: string;
  p: number;
  s: string;
  d: string;
}

interface HeatmapChartProps {
  data: DataItem[];
  study_id: string;
  onBarClick: (patient: string, study: string) => void;
}

const HeatmapChart: React.FC<HeatmapChartProps> = ({ data, study_id, onBarClick }) => {
  
  const trialArmNames = useMemo(
    () => Array.from(new Set(data.map((item) => item.t))),
    [data]
  );
  const patientIds = useMemo(
    () => Array.from(new Set(data.map((item) => item.p))),
    [data]
  );
  const patientIdsAsStrings = useMemo(
    () => patientIds.map(String),
    [patientIds]
  );
  const [isSorted, setIsSorted] = useState(true);

  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [selectedSortOption, setSelectedSortOption] = useState("trialId");
  const [selectedXAxisSortOption, setSelectedXAxisSortOption] = useState("matchCount");
  const plotRef = useRef<any>(null);



  const patientCountByArm = useMemo(() => {
    return trialArmNames.reduce((acc, trialArm) => {
      const patientsInArm = new Set(
        data.filter((item) => item.t === trialArm).map((item) => item.p)
      );
      acc[trialArm] = patientsInArm.size;
      return acc;
    }, {} as Record<string, number>);
  }, [data, trialArmNames]);

  const armCountByPatient = useMemo(() => {
    return patientIdsAsStrings.reduce((acc, patientId) => {
      const armsInPatient = new Set(
        data.filter((item) => String(item.p) === patientId).map((item) => item.t)
      );
      acc[patientId] = armsInPatient.size;
      return acc;
    }, {} as Record<string, number>);
  }, [data, patientIdsAsStrings]);

  const [sortedData, setSortedData] = useState(() => ({
    trialArms: [...trialArmNames].sort(
      (a, b) => patientCountByArm[a] - patientCountByArm[b]
    ),
    patients: [...patientIdsAsStrings].sort(
      (a, b) => armCountByPatient[b] - armCountByPatient[a]
    ),
  }));

  // Root-level oncotree categories extracted from the mapping file.
  const oncoRootKeys = useMemo(() => Object.keys(oncotreeMapping).sort(), []);

  // Map each detailed diagnosis name to its high-level root category.
  const detailToRootMap = useMemo(() => {
    const m = new Map<string, string>();
    oncoRootKeys.forEach((root) => {
      const arr = (oncotreeMapping as Record<string, string[]>)[root] || [];
      arr.forEach((d) => m.set(d, root));
    });
    return m;
  }, [oncoRootKeys]);

  const unknownRootKey = "Unknown";

  // The actual root categories present in the current data set.
  // Any diagnosis not found in oncotree_mapping_high.json is mapped to the
  // special Unknown category so it can receive the Unknown color from the
  // oncotree_high_colors.json palette.
  const cCategories = useMemo(
    () => Array.from(
      new Set(data.map((item) => detailToRootMap.get(item.d) ?? unknownRootKey))
    ).sort(),
    [data, detailToRootMap]
  );

  const effectiveRootKeys = useMemo(() => {
    const keys = [...oncoRootKeys];
    if (cCategories.includes(unknownRootKey) && !keys.includes(unknownRootKey)) {
      keys.push(unknownRootKey);
    }
    return keys;
  }, [oncoRootKeys, cCategories]);

  // Assign each root category a discrete integer value used in the z matrix.
  // Plotly maps numeric z values to colors in the colorscale, so the values
  // must be stable integers for each root category.
  const cIndexMap = useMemo(() => {
    return effectiveRootKeys.reduce<Record<string, number>>((acc, root, idx) => {
      acc[root] = idx + 1;
      return acc;
    }, {} as Record<string, number>);
  }, [effectiveRootKeys]);

  // Build a lookup from root category name to the color value defined in
  // oncotree_high_colors.json. This keeps the actual color palette external
  // and easy to update without changing the heatmap logic.
  const oncoRootColorMap = useMemo(() => {
    return (oncotreeHighColors as Array<{ oncotree_rootnode: string; color: string }>).reduce(
      (acc, item) => {
        acc[item.oncotree_rootnode] = item.color;
        return acc;
      },
      {} as Record<string, string>
    );
  }, []);

  // Generate the Plotly discrete colorscale stops for the heatmap.
  // Stop 0 is reserved for missing values and uses light grey.
  // Each subsequent stop is tied to a root category and uses the color
  // defined in oncotree_high_colors.json.
  const heatmapColorscale = useMemo((): [number, string][] => {
    const numRoots = effectiveRootKeys.length;

    const stops = effectiveRootKeys.map((root, idx) => [
      (idx + 1) / numRoots,
      oncoRootColorMap[root] || "#000000",
    ] as [number, string]);

    return [[0, "lightgrey"], ...stops];
  }, [effectiveRootKeys, oncoRootColorMap]);

  const trialPatientDataMap = useMemo(() => {
    const map = new Map<string, Map<string, string>>();
    data.forEach((item) => {
      const trialArmId = item.t;
      const patientId = String(item.p);
      if (!map.has(trialArmId)) {
        map.set(trialArmId, new Map());
      }
      map.get(trialArmId)!.set(patientId, item.d);
    });
    return map;
  }, [data]);

  const trialPatientRootMap = useMemo(() => {
    const map = new Map<string, Map<string, string>>();
    data.forEach((item) => {
      const trialArmId = item.t;
      const patientId = String(item.p);
      if (!map.has(trialArmId)) {
        map.set(trialArmId, new Map());
      }
      const root = detailToRootMap.get(item.d) ?? unknownRootKey;
      map.get(trialArmId)!.set(patientId, root);
    });
    return map;
  }, [data, detailToRootMap]);

  const heatmapMatrixWithColors = useMemo(() => {
    const { trialArms, patients } = sortedData;
    return trialArms.map((trialArm) =>
      patients.map((patientId) => {
        const cValue = trialPatientRootMap.get(trialArm)?.get(patientId);
        return cValue ? cIndexMap[cValue] : 0;
      })
    );
  }, [sortedData, cIndexMap, trialPatientRootMap]);

  const customDataMatrix = useMemo(() => {
    const { trialArms, patients } = sortedData;
    return trialArms.map((trialArm) =>
      patients.map((patientId) => trialPatientDataMap.get(trialArm)?.get(patientId) || "")
    );
  }, [sortedData, trialPatientDataMap]);

  const sortDataByCount = () => {
    // Sort patients by the number of trial arms they are matched to, in descending order.
    const sortedPatients = [...patientIdsAsStrings].sort(
      (a, b) => armCountByPatient[b] - armCountByPatient[a]
    );

    //Sort trial arms by patient count in descending order (most patients first).
    const sortedTrialArms = [...trialArmNames].sort(
      (a, b) => patientCountByArm[a] - patientCountByArm[b]
    );
    
    setSortedData({
      trialArms: sortedTrialArms,
      patients: sortedPatients,
    });
    setIsSorted(true);
  };

  const sortDataByTrialId = () => {
    const sortedTrialArms = [...trialArmNames].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
    );

    setSortedData({
      trialArms: sortedTrialArms,
      patients: sortedData.patients,
    });
    setIsSorted(true);
  };

  const unsortData = () => {
    setSortedData({
        trialArms: trialArmNames,
      patients: patientIdsAsStrings,
    });
    setIsSorted(false);
  };

  const sortXAxisByMatchCount = () => {
    const sortedPatients = [...sortedData.patients].sort(
      (a, b) => armCountByPatient[b] - armCountByPatient[a]
    );
    setSortedData({
      trialArms: sortedData.trialArms,
      patients: sortedPatients,
    });
  };

  const getPatientDiagnosis = (patientId: string) => {
    const matchingItem = data.find((item) => String(item.p) === patientId);
    if (!matchingItem) return "";
    return matchingItem.d;
  };

  const getPatientDiagnosisType = (patientId: string) => {
    const diagnosis = getPatientDiagnosis(patientId);
    return detailToRootMap.get(diagnosis) || diagnosis;
  };

  const sortXAxisByDiagnosis = () => {
    const sortedPatients = [...sortedData.patients].sort((a, b) => {
      const diagnosisA = getPatientDiagnosis(a);
      const diagnosisB = getPatientDiagnosis(b);
      return diagnosisA.localeCompare(diagnosisB);
    });
    setSortedData({
      trialArms: sortedData.trialArms,
      patients: sortedPatients,
    });
  };

  const sortXAxisByDiagnosisType = () => {
    const sortedPatients = [...sortedData.patients].sort((a, b) => {
      const rootA = getPatientDiagnosisType(a);
      const rootB = getPatientDiagnosisType(b);
      const indexA = cIndexMap[rootA] ?? Number.MAX_SAFE_INTEGER;
      const indexB = cIndexMap[rootB] ?? Number.MAX_SAFE_INTEGER;
      if (indexA !== indexB) {
        return indexA - indexB;
      }
      return rootA.localeCompare(rootB);
    });
    setSortedData({
      trialArms: sortedData.trialArms,
      patients: sortedPatients,
    });
  };

  const handleClick = (event: any) => {
    if (event.points.length > 0) {
      const patientValue = event.points[0].x;
      const armValue = event.points[0].y;
      const studyValue = getStudyForPoint(armValue, patientValue);
      const cbiPortalUrl= process.env.REACT_APP_CBIOPORTAL_URL
      const link = `${cbiPortalUrl}/patient?studyId=${studyValue}&caseId=${patientValue}`;
      window.open(link, "_blank");
    }
  };

  const getStudyForPoint = (trialArm: string, patientId: string) => {
    const matchingItem = data.find(
      (item) => item.t === trialArm && String(item.p) === patientId
    );
    if (!matchingItem) return "N/A";
    try {
      return matchingItem.s;
    } catch (error) {
      console.error("Error parsing combineddata:", error);

    }
  };

    const getDiagnosisForPoint = (trialArm: string, patientId: string) => {
    const matchingItem = data.find(
      (item) => item.t === trialArm && String(item.p) === patientId
    );
    if (!matchingItem) return "N/A";
    try {
      return matchingItem.d;
    } catch (error) {
      console.error("Error in getDiagnosisForPoint finding diagnosis:", error);

    }
  };

  const getStudyByTrial = (trialArm: string) => {
    const matchingItem = data.find(
      (item) => item.t === trialArm 
    );
    if (!matchingItem) return "";
    try {
      return matchingItem.s;
    } catch (error) {
      console.error("Error parsing combineddata:", error);

    }
  };

  const annotations = sortedData.trialArms.map((label, index) => {
    return {
      x: -0.1,
      y: index,
      xref: "paper" as const, // Explicitly cast to the correct type
      yref: "y" as const, // Explicitly cast to the correct type
      text: label,
      showarrow: false,
      font: {
        size: 12,
      },
      align: "left" as const, // Explicitly cast to the correct type
    };
  });
  

  const rowHeight = 25;
  const chartHeight = rowHeight * trialArmNames.length;
  const columnHeight = 8;
  let chartColumnHeight = patientIds.length > 75 ? 800 : columnHeight * patientIds.length;

  const elementWidth = Number(chartColumnHeight) / patientIdsAsStrings.length;
  const [xgap, setXgap] = useState(elementWidth / 2);

  const handleRelayout = (layout: any) => {
    if (layout["xaxis.range[0]"] && layout["xaxis.range[1]"]) {
      const visibleRange = layout["xaxis.range[1]"] - layout["xaxis.range[0]"];
      const newXgap = Number(chartColumnHeight) / visibleRange / 2;
      setXgap(newXgap);
    }
  };

  const downloadHeatmapPNG = async () => {
    const plotly = (window as any).Plotly;
    const graphDiv = plotRef.current;

    if (!plotly || !graphDiv) {
      console.warn("Plotly or graph div not available for export.");
      return;
    }

    try {
      const width = Math.max(640, 200 + Number(chartColumnHeight) + patientIdsAsStrings.length * xgap);
      const height = Math.max(480, 200 + chartHeight);
      const pngDataUrl = await plotly.toImage(graphDiv, {
        format: "png",
        width,
        height,
      });

      const image = new Image();
      image.src = pngDataUrl;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = (err) => reject(err);
      });

      const legendHeight = 40 + Math.ceil(effectiveRootKeys.length / 5) * 24;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height + legendHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        console.warn("Unable to create canvas context for export.");
        return;
      }

      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, width, height);

      ctx.font = "12px Arial, sans-serif";
      ctx.fillStyle = "black";
      ctx.textBaseline = "middle";

      const markerSize = 12;
      const gap = 10;
      const itemPadding = 10;
      let x = 8;
      let y = height + 20;

      effectiveRootKeys.forEach((root, idx) => {
        const label = String(root);
        const textWidth = ctx.measureText(label).width;
        const itemWidth = markerSize + 6 + textWidth + itemPadding;

        if (x + itemWidth > width - 8) {
          x = 8;
          y += 24;
        }

        ctx.fillStyle = oncoRootColorMap[root] || "#000000";
        ctx.fillRect(x, y - markerSize / 2, markerSize, markerSize);
        ctx.fillStyle = "black";
        ctx.fillText(label, x + markerSize + 6, y);

        x += itemWidth;
      });

      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/png");
      link.download = "heatmap-with-legend.png";
      link.click();
    } catch (error) {
      console.error("Failed to download heatmap PNG:", error);
    }
  };

  const handleChange = (selectedList: any) => {
    setSelectedOptions(selectedList);
  };
 
  return (
    <div className="heatplot-container">
      <div className="filters-container">
        <label>Patient Id's</label>
        <MultiSelect
          id="patientIdsMultiSelect"
          className="fixed-width-select w-full md:w-20rem"
          options={patientIdsAsStrings}
          value={selectedOptions}
          placeholder="Patient Id's"
          display="chip"
          filter
          onChange={(e) => handleChange(e.value)}
        />
        <div className="sort-dropdown-container">
          <label htmlFor="sortDropdown">Sort Y-Axis By:</label>
          <Dropdown
            id="sortDropdown"
            className="w-full md:w-8rem"
            value={selectedSortOption}
            options={[
              { label: "Trial Id", value: "trialId" },
              { label: "Patient Match Count", value: "patientCount" },
              { label: "Default", value: "unsort" },
            ]}
            onChange={(e) => {
              setSelectedSortOption(e.value);
              if (e.value === "trialId") {
                sortDataByTrialId();
              } else if (e.value === "patientCount") {
                sortDataByCount();
              } else if (e.value === "unsort") {
                unsortData();
              }
            }}
            placeholder="Select Sorting Option"
          />
        </div>
        <div className="sort-dropdown-container">
          <label htmlFor="xAxisSortDropdown">Sort X-Axis By:</label>
          <Dropdown
            id="xAxisSortDropdown"
            className="w-full md:w-8rem"
            value={selectedXAxisSortOption}
            options={[
              { label: "Match Count", value: "matchCount" },
              { label: "Diagnosis", value: "diagnosis" },
              { label: "DiagnosisType", value: "diagnosisType" },
            ]}
            onChange={(e) => {
              setSelectedXAxisSortOption(e.value);
              if (e.value === "matchCount") {
                sortXAxisByMatchCount();
              } else if (e.value === "diagnosis") {
                sortXAxisByDiagnosis();
              } else if (e.value === "diagnosisType") {
                sortXAxisByDiagnosisType();
              }
            }}
            placeholder="Select X-Axis Sorting Option"
          />
        </div>
      </div>

      <div className="chart-container">
        <Plot
        data={[
          {
            z: heatmapMatrixWithColors,
            x: sortedData.patients,
            y: sortedData.trialArms,
            customdata: customDataMatrix,
            type: "heatmap",
            colorscale: heatmapColorscale,
            showscale: false,
            zmin: 0,
            zmax: effectiveRootKeys.length,
            hovertemplate:
              `<b>Patient ID:</b> %{x}<br>` +
              `<b>Trial Arm:</b> %{y}<br>` +
              `<b>Diagnosis:</b> %{customdata}<br>` +
              "<extra></extra>",
            xgap,
            ygap: 6,
            hoverlabel: {
              bgcolor: "white",
              font: {
                color: "black",
                size: 12,
              },
            },
          },
        ]}
        onInitialized={(_figure, graphDiv) => {
          plotRef.current = graphDiv;
        }}
        onUpdate={(_figure, graphDiv) => {
          plotRef.current = graphDiv;
        }}
        layout={{
          xaxis: { showticklabels: false, type: "category", ticks: "", showgrid: false },
          yaxis: { 
            tickfont: { size: 12 }, 
            type: "category", showticklabels: true, automargin: true, showgrid: false },
          height: Math.max(480, 200 + chartHeight),
          width: Math.max(640, 200 + Number(chartColumnHeight) + patientIdsAsStrings.length * xgap),
          autosize: false,
          plot_bgcolor: "white",
          paper_bgcolor: "white",
        }}
        onClick={(event) => {
          if (event.points.length > 0) {
            const patientValue = String(event.points[0].x);
            const armValue = String(event.points[0].y);
            const studyValue = String(getStudyForPoint(armValue, patientValue));
            onBarClick(patientValue,studyValue);
          }
        }}
        />
        <div style={{ marginTop: 10, textAlign: "center" }}>
          <button type="button" className="download-heatmap-button" onClick={downloadHeatmapPNG}>
            Download Heatmap PNG
          </button>
        </div>
      {/* Legend (rendered outside the Plotly canvas). Plotly's built-in
          export button will capture only the Plotly graph; the legend here
          remains visible in the page below the plot for user reference. */}
      <div className="heatplot-legend" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        {effectiveRootKeys.map((root) => (
          <div key={root} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ width: 16, height: 16, background: oncoRootColorMap[root], border: "1px solid #ffffff" }} />
            <div style={{ fontSize: 12 }}>{root}</div>
          </div>
        ))}
      </div>      
     </div>
    </div>
  );
};

export default React.memo(HeatmapChart);
