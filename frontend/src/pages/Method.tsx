import { useData } from '../state/DataContext';
import { EXPOSURE_RADIUS_KM, LOW_PRECISION_CV } from '../data/model';
import { IllustrativeBadge, PageHead, SourceBadge, Takeaway } from '../components/ui';

/** Transparent decision rules and data limits, as the ICARE ethical-use guidance requires. */
export default function Method() {
  const { payload, analogs, weights } = useData();
  return (
    <>
      <PageHead eyebrow="Method & limits" title="How the indicators are built, and what they cannot tell you" />
      <Takeaway>
        Two of the three links in the chain rest on official data (PSA poverty, BLGF disaster funds). The cyclone-exposure link is illustrative until authoritative hazard data is connected.
      </Takeaway>

      <div className="grid grid-2" style={{ marginTop: 'var(--s5)' }}>
        <section className="card">
          <h2 style={{ marginBottom: 12 }}>Data sources and how strong each one is</h2>
          <table>
            <thead><tr><th>Link</th><th>Source</th><th>Strength</th></tr></thead>
            <tbody>
              <tr><td>Budget</td><td>BLGF LDRRMF by LGU, FY2018–2025 (appropriation and expenditure). Summed over all LGUs in a province, excluding HUCs, which PSA reports separately.</td><td><SourceBadge>Official</SourceBadge></td></tr>
              <tr><td>Poverty</td><td>PSA Official Poverty Statistics 2018/2021/2023: population poverty incidence with 90% CI and CV.</td><td><SourceBadge>Official</SourceBadge></td></tr>
              <tr><td>Population</td><td>Derived as poor population ÷ poverty incidence (PSA magnitudes). Approximate.</td><td><SourceBadge>Derived</SourceBadge></td></tr>
              <tr><td>Location</td><td>Median coordinate of geotagged DPWH contracts per province (BetterGov.PH). BARMM provinces use approximate capital-town points.</td><td><SourceBadge>Derived</SourceBadge></td></tr>
              <tr><td>Cyclone exposure</td><td>{analogs.length} historical tracks hand-approximated from public best-track summaries. Not in the ICARE repository.</td><td><IllustrativeBadge /></td></tr>
              <tr><td>Impacts of analogs</td><td>Reported deaths, rounded, as publicly reported by NDRRMC. Verify before citing.</td><td><IllustrativeBadge label="External" /></td></tr>
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2 style={{ marginBottom: 12 }}>Decision rules (published)</h2>
          <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 10 }}>
            <li><strong>Disaster fund per person</strong> = 2023 LDRRMF appropriation ÷ derived 2023 population.</li>
            <li><strong>Exposure index</strong> = Σ over analog storms of (peak wind ÷ 235 km/h) × max(0, 1 − distance ÷ 250 km), rescaled to 0–100. A storm counts as a "hit" within {EXPOSURE_RADIUS_KM} km.</li>
            <li><strong>Overlap score</strong> = weighted mean of percentile ranks: poverty (higher = worse), disaster fund per person (lower = worse), exposure (higher = worse). Current weights {weights.poverty} : {weights.budget} : {weights.exposure}.</li>
            <li><strong>Low precision</strong> flag: PSA coefficient of variation above {LOW_PRECISION_CV}%.</li>
            <li><strong>Correlation</strong>: Spearman rank correlation, with approximate p-values. Labels: |ρ| &lt; 0.1 none, &lt; 0.3 weak, &lt; 0.5 moderate, otherwise strong.</li>
            <li><strong>Suggested first step</strong>: chosen by rule. Utilisation below 50% → capacity support; bottom-third funding with normal utilisation → fund adequacy; top-third exposure → preparedness; otherwise → social protection.</li>
          </ul>
        </section>

        <section className="card">
          <h2 style={{ marginBottom: 12 }}>Known gaps</h2>
          <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 8 }}>
            <li>No tropical-cyclone track, storm-surge or hazard-map file ships with the ICARE repository, even though the README lists one.</li>
            <li>No province boundary file is available, so the map shows symbols at representative points.</li>
            <li>NCR (Metro Manila) has no province-level poverty estimate and is excluded.</li>
            <li>LDRRMF is a <em>local</em> fund. National response (NDRRMF, DSWD, DPWH) is not included in "budget per person".</li>
            <li>Poverty data is from 2023 and budgets from FY2023. FY2025 budget figures are preliminary.</li>
            <li>Three years of poverty data cannot support causal or trend claims.</li>
          </ul>
        </section>

        <section className="card">
          <h2 style={{ marginBottom: 12 }}>Ethical use</h2>
          <p>All indicators are exploratory and structural. They describe patterns across provinces and do not allege wrongdoing by any LGU, official or contractor. A high priority rank means "look closer", not "failed".</p>
          <p className="card__sub" style={{ marginTop: 12 }}>Data build: {payload ? new Date(payload.generatedAt).toLocaleString() : '…'} · tools/build-data.mjs</p>
        </section>
      </div>
    </>
  );
}
