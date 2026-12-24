import { useEffect } from "react";

import type { Classroom, Submission, User } from "../api/classrooms";
import { Button } from "../ui/Button";
import { useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { lazyPage } from "../ui/parts";
import type { StudioSeed } from "./seed";
import { loadWork, localSeed, parseStudioPath, type RemoteSource, type StudioSource } from "./source";

const Studio = lazyPage("estudio", async () => (await import("./Studio")).Studio);
const FieldStudio = lazyPage("campo", async () => (await import("../field/FieldStudio")).FieldStudio);

interface CommonProps {
  user: User;
  classroom: Classroom | undefined;
  onOpen: (source: StudioSource) => void;
  onSent: (submission: Submission) => void;
  onGraphSaved: () => void;
}

interface Props extends CommonProps {
  /** Parte do endereço que diz o que abrir. Troque a `key` ao mudar. */
  path: string;
  /** O endereço pode ser de outra turma da mesma pessoa. */
  onClassroom: (id: string) => void;
}

/** Abre no Estúdio o que o endereço da página indica, inclusive depois de recarregar. */
export function Workbench({ path, onClassroom, ...common }: Props) {
  const source = parseStudioPath(path);
  return "id" in source ? (
    <RemoteWork {...common} path={path} source={source} onClassroom={onClassroom} />
  ) : (
    <OpenWork {...common} seed={localSeed(source.kind)} />
  );
}

function RemoteWork(props: Props & { source: RemoteSource }) {
  const { path, source, onClassroom, ...common } = props;
  const { data, error, reload } = useResource(path, () => loadWork(source));
  const owner = data?.classroomId;
  const elsewhere = owner !== undefined && owner !== common.classroom?.id;

  useEffect(() => {
    if (elsewhere) onClassroom(owner);
    // eslint-disable-next-line
  }, [elsewhere, owner]);

  const leave = () => common.onOpen({ kind: "livre" });
  if (error) {
    return (
      <>
        <LoadError message={error} onRetry={reload} />
        <Button className="mx-4" onClick={leave}>
          Abrir o Estúdio em branco
        </Button>
      </>
    );
  }
  if (!data || elsewhere) return <Loading label="Abrindo o Estúdio…" />;
  return <OpenWork {...common} seed={data.seed} onLeave={leave} />;
}

function OpenWork(props: CommonProps & { seed: StudioSeed; onLeave?: () => void }) {
  const { user, classroom, seed, onOpen, onLeave, onSent, onGraphSaved } = props;
  // O rascunho é de cada turma.
  const key = classroom?.id;
  if (seed.field) {
    return (
      <FieldStudio
        key={key}
        user={user}
        classroom={classroom}
        seed={seed}
        onLeave={() => onOpen({ kind: "livre" })}
        onGraphSaved={onGraphSaved}
        onSent={onSent}
      />
    );
  }
  return (
    <Studio
      key={key}
      user={user}
      classroom={classroom}
      seed={seed}
      onOpenField={(model) => onOpen({ kind: model === "heat" ? "calor" : "corda" })}
      {...(onLeave ? { onLeave } : {})}
      onGraphSaved={onGraphSaved}
      onSent={onSent}
    />
  );
}
