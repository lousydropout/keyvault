import { assign, setup } from "xstate";
import { builtin, type Detection } from "../../../shared/formFields";

type Context = {
  preview?: (Detection & { selected: boolean })[];
  matches?: (string | null)[];
  error?: string;
};
type Event =
  | { type: "DETECT" } | { type: "DETECTED"; fields: Detection[] }
  | { type: "TOGGLE"; index: number } | { type: "PICK" }
  | { type: "TEST" } | { type: "TESTED"; matches: (string | null)[] }
  | { type: "FAILED"; error: string } | { type: "RESET" };

// Only page descriptors enter this flow. Login values live in the editor.
// Testing returns to the same draft, including its checkbox selections.
export const fieldMappingMachine = setup({
  types: { context: {} as Context, events: {} as Event },
  actions: {
    clear: assign({ preview: undefined, matches: undefined, error: undefined }),
    clearResult: assign({ matches: undefined, error: undefined }),
  },
}).createMachine({
  id: "fieldMapping",
  initial: "editing",
  context: {},
  on: { RESET: { target: ".editing", actions: "clear" } },
  states: {
    editing: {
      on: {
        DETECT: { target: "detecting", actions: "clear" },
        PICK: { target: "picking", actions: "clear" },
        TEST: { target: "testing", actions: "clearResult" },
      },
    },
    detecting: {
      on: {
        DETECTED: { target: "reviewing", actions: assign({
          preview: ({ event }) => event.fields.map(({ role, label, target }) =>
            ({ role, label, target, selected: builtin(role) })),
        }) },
        FAILED: { target: "editing", actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    reviewing: {
      on: {
        TOGGLE: { actions: ["clearResult", assign({
          preview: ({ context, event }) => context.preview?.map((item, index) =>
            !builtin(item.role) && index === event.index ? { ...item, selected: !item.selected } : item),
        })] },
        TEST: { target: "testing", actions: "clearResult" },
      },
    },
    testing: {
      on: {
        TESTED: { target: "returning", actions: assign({ matches: ({ event }) => event.matches }) },
        FAILED: { target: "returning", actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    returning: {
      always: [{ guard: ({ context }) => !!context.preview, target: "reviewing" }, { target: "editing" }],
    },
    picking: {
      on: { FAILED: { target: "editing", actions: assign({ error: ({ event }) => event.error }) } },
    },
  },
});
