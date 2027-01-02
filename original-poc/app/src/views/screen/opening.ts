import type { Container, Project } from "@ui-editor/poc-model";
import { useMemo } from "react";
import { openingScope } from "../../expr/scope";
import {
  chosenName,
  chosenSample,
  sampleParams,
  sampleRecords,
  type SampleRecords,
} from "../../preview/sample-record";
import { useEditor } from "../../state/store";
import type { Opening } from "./node-help";

/**
 * その画面・ダイアログの「表示するデータ」と、それで開いた直後の値。式の欄の結果と、木・欄の誤りに使う
 * （作り直すのは、プロジェクト・画面・表示するデータが変わったとき）。
 */
export function useOpening(
  project: Project,
  container: Container,
): { sample: SampleRecords | undefined; sampleId: string; opening: Opening } {
  const chosen = useEditor((s) => s.samples[container.id]);
  const sample = useMemo(() => sampleRecords(project, container), [project, container]);
  const sampleId = chosenSample(sample, chosen);
  const opening = useMemo<Opening>(
    () => ({
      scope: openingScope(project, container, sampleParams(sample, sampleId)),
      where: sample
        ? `表示するデータ: ${chosenName(sample, sampleId) ?? "レコードなし"}`
        : "開いた直後の値",
    }),
    [project, container, sample, sampleId],
  );
  return { sample, sampleId, opening };
}
