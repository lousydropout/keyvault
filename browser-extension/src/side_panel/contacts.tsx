import { lazy, Suspense } from "react";
import { SolidScreen } from "@/components/SolidScreen";
import type { View } from "@/components/header";
import { VIEW } from "@/constants/hookVariables";
import { useStoreWriter } from "@/hooks/useBrowserStore";

type Options = { github?: boolean; blocked?: boolean };

const ContactBook = lazy(async () => {
  const { mountContacts } = await import("./ContactBook.solid");
  return { default: function Book(props: Options & { navigate: (view: View) => void }) {
    return <SolidScreen key={String(!!props.github)} mount={mountContacts} props={props} />;
  } };
});

export function Contacts(props: Options) {
  const navigate = useStoreWriter<View>(VIEW, "Contacts", false);
  return <Suspense fallback={<main className="page" role="status">Opening contacts…</main>}>
    <ContactBook {...props} navigate={navigate}/>
  </Suspense>;
}
