import { lazy, Suspense } from "react";

const ContactBook = lazy(() => import("./ContactBook"));

export function Contacts(props: { github?: boolean; blocked?: boolean }) {
  return <Suspense fallback={<main className="page" role="status">Opening contacts…</main>}>
    <ContactBook {...props}/>
  </Suspense>;
}
