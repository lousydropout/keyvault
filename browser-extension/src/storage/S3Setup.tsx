import { SolidScreen } from "../components/SolidScreen";
import { mountS3Setup, type S3SetupProps } from "./S3Setup.solid";

export default function S3Setup(props: S3SetupProps) {
  return <SolidScreen mount={mountS3Setup} props={props} />;
}
