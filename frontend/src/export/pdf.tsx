import { Document, Image, Page, pdf, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { ReactNode } from "react";

import type { DiagnosticRow } from "../lab/Diagnostics";
import { figureToPng } from "../lab/Plot";
import { COLORS } from "../theme";
import { BOLD, loadFonts, MONO, SANS } from "./fonts";
import { PdfMarkdown, TextLine } from "./PdfMarkdown";
import { PdfMath, type TextSetting } from "./PdfMath";
import type { Report } from "./report";

const MARGIN = 44;
const TEXT: TextSetting = { fontSize: 10, lineHeight: 1.4, width: 595 - 2 * MARGIN };
const styles = StyleSheet.create({
  page: {
    padding: MARGIN,
    fontFamily: SANS,
    fontSize: TEXT.fontSize,
    lineHeight: TEXT.lineHeight,
    color: COLORS.text,
  },
  heading: {
    fontFamily: BOLD,
    fontSize: 11,
    borderBottom: `1 solid ${COLORS.border}`,
    paddingBottom: 3,
    marginTop: 12,
    marginBottom: 8,
  },
  row: { flexDirection: "row", borderBottom: `0.5 solid ${COLORS.border}`, paddingVertical: 2 },
  label: { width: 110, paddingRight: 6, color: COLORS.muted },
  value: { flex: 1 },
});

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View>
      <Text style={styles.heading} minPresenceAhead={40}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const Rows = ({ rows }: { rows: DiagnosticRow[] }) =>
  rows.map(({ label, value }) => (
    <View key={label} style={styles.row} wrap={false}>
      <View style={styles.label}>
        <TextLine fontSize={10}>{label}</TextLine>
      </View>
      <View style={styles.value}>
        <TextLine fontSize={10} style={{ fontFamily: MONO }}>
          {value}
        </TextLine>
      </View>
    </View>
  ));

export function ReportDocument({ report, chart }: { report: Report; chart: string }) {
  return (
    <Document title={report.title} creator="Verhulst Lab" language="pt-BR">
      <Page size="A4" style={styles.page}>
        <TextLine fontSize={16} style={{ fontFamily: BOLD, marginBottom: 12 }}>
          {report.title}
        </TextLine>
        {report.statement.trim() && (
          <Section title="Enunciado">
            <PdfMarkdown source={report.statement} setting={TEXT} />
          </Section>
        )}
        <Section title="Equação">
          <PdfMath latex={report.latex} display {...TEXT} fontSize={12} />
        </Section>
        {report.theory?.trim() && (
          <Section title="Teoria utilizada">
            <PdfMarkdown source={report.theory} setting={TEXT} />
          </Section>
        )}
        {report.steps.trim() && (
          <Section title="Resolução">
            <PdfMarkdown source={report.steps} setting={TEXT} />
          </Section>
        )}
        <Section title="Parâmetros">
          <Rows rows={report.parameters} />
        </Section>
        <View wrap={false}>
          <Section title="Gráfico">
            <Image src={chart} style={{ width: "100%" }} />
          </Section>
        </View>
        {report.diagnostics.length > 0 && (
          <Section title="Diagnóstico numérico">
            <Rows rows={report.diagnostics} />
          </Section>
        )}
      </Page>
    </Document>
  );
}

export async function reportToPdf(report: Report): Promise<Blob> {
  const [chart] = await Promise.all([
    figureToPng(report.figure, { width: 760, height: 430, scale: 3 }),
    loadFonts(),
  ]);
  return pdf(<ReportDocument report={report} chart={chart} />).toBlob();
}
