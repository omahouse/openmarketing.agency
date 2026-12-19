/** The saved numbers behind a campaign's dashboard, folded under it: a reader opens them only to check a number. */

import type { ObservationQueryResult } from "@/lib/analytics";

export function SavedRecords({ records }: { records: ObservationQueryResult["observations"] }) {
  const rows = records.source.map((source, index) => ({
    source, account: records.account[index], name: records.metric[index], period: records.period[index],
    value: records.value[index], details: records.dimensions[index],
  }));
  return (
    <details className="analytics-generation analytics-records">
      <summary>Saved numbers behind this dashboard</summary>
      <div className="analytics-generation-body">
        <p>{records.note}</p>
        {rows.length > 0 && (
          <div className="analytics-records-table" tabIndex={0} role="region" aria-label="Saved numbers">
            <table>
              <thead>
                <tr><th scope="col">Source</th><th scope="col">Account</th><th scope="col">Name</th><th scope="col">Period</th>
                  <th scope="col">Value</th><th scope="col">Details</th></tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={index}>
                    <td>{row.source}</td><td>{row.account}</td><td>{row.name}</td><td>{row.period}</td>
                    <td>{row.value}</td><td>{row.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </details>
  );
}
