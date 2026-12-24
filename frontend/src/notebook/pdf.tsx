import { Document, Image, Page, pdf, StyleSheet, Text, View } from "@react-pdf/renderer";

import type { Notebook } from "../api/notebooks";
import { BOLD, loadFonts, SANS } from "../export/fonts";
import { PdfMarkdown, TextLine } from "../export/PdfMarkdown";
import type { TextSetting } from "../export/PdfMath";
import { type Byline, bylineOf, bylineText } from "./authorship";
import { SECTIONS, sortReferences } from "./structure";

const CM = 28.35;
const TEXT: TextSetting = { fontSize: 11, lineHeight: 1.5, width: 595 - 5 * CM };
const centered = { justifyContent: "center" } as const;
const styles = StyleSheet.create({
  // Margens usuais em trabalhos acadêmicos no Brasil.
  page: {
    paddingTop: 3 * CM,
    paddingLeft: 3 * CM,
    paddingRight: 2 * CM,
    paddingBottom: 2 * CM,
    fontFamily: SANS,
    fontSize: TEXT.fontSize,
    lineHeight: TEXT.lineHeight,
  },
  heading: { fontFamily: BOLD, fontSize: 12, marginTop: 12, marginBottom: 6 },
  number: { position: "absolute", top: 1.8 * CM, right: 2 * CM, fontSize: 9 },
});

interface Props {
  notebook: Notebook;
  images: string[];
  byline?: Byline;
}

export function NotebookDocument({ notebook, images, byline = bylineOf(notebook) }: Props) {
  const { title, content } = notebook;
  // Também nos dados do arquivo: sem identificação, o nome não pode aparecer nas propriedades.
  const author = byline.authors.map(({ name }) => name).join("; ");
  const [names, ...details] = bylineText(byline);
  let number = 0;
  return (
    <Document title={title} {...(author ? { author } : {})} language="pt-BR">
      <Page size="A4" style={styles.page}>
        <Text style={styles.number} fixed render={({ pageNumber }) => String(pageNumber)} />
        <TextLine fontSize={14} style={{ ...centered, fontFamily: BOLD, marginBottom: 8 }}>
          {title}
        </TextLine>
        <View style={{ marginBottom: 18 }}>
          {names && (
            <TextLine fontSize={11} style={centered}>
              {names}
            </TextLine>
          )}
          {details.map((line) => (
            <TextLine key={line} fontSize={9.5} style={centered}>
              {line}
            </TextLine>
          ))}
        </View>
        {SECTIONS.map(({ id, title: name }) => {
          const text = content.sections[id]?.trim();
          const figures = id === "results" ? content.figures : [];
          if (!text && figures.length === 0) return null;
          const numbered = id !== "abstract" && id !== "keywords";
          if (numbered) number += 1;
          return (
            <View key={id}>
              <Text style={styles.heading} minPresenceAhead={40}>
                {numbered ? `${number} ${name}` : name}
              </Text>
              {text && <PdfMarkdown source={text} setting={TEXT} />}
              {figures.map(({ graph_id, caption }, i) => {
                const image = images[i];
                return image ? (
                  <View key={graph_id} wrap={false}>
                    <Image src={image} style={{ width: "85%", alignSelf: "center" }} />
                    <TextLine fontSize={9} style={{ ...centered, marginTop: 4, marginBottom: 12 }}>
                      {`Figura ${i + 1}: ${caption || "gráfico do autor"}`}
                    </TextLine>
                  </View>
                ) : null;
              })}
            </View>
          );
        })}
        {content.references.length > 0 && (
          <View>
            <Text style={styles.heading} minPresenceAhead={40}>
              Referências
            </Text>
            {sortReferences(content.references).map((reference) => (
              <PdfMarkdown key={reference} source={reference} setting={TEXT} />
            ))}
          </View>
        )}
      </Page>
    </Document>
  );
}

export async function notebookToPdf(
  notebook: Notebook,
  images: string[],
  byline?: Byline,
): Promise<Blob> {
  await loadFonts();
  const document = (
    <NotebookDocument notebook={notebook} images={images} {...(byline ? { byline } : {})} />
  );
  return pdf(document).toBlob();
}
