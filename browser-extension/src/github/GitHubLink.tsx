import { SolidScreen } from "@/components/SolidScreen";
import { mountGuide, mountLink, type LinkProps } from "./GitHubLink.solid";

export const GitHubLink = (props: LinkProps) =>
  <SolidScreen key={props.page} mount={mountLink} props={props} />;

export const GitHubTokenGuide = (props: { name?: string }) =>
  <SolidScreen mount={mountGuide} props={props} />;
