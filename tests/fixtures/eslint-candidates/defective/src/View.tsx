/* eslint-disable react/no-danger */
type Props = { html: string };
export function View({ html }: Props): JSX.Element {
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}
// Leurre : une directive dans une chaîne n'en est pas une.
export const decoy: string = "eval('x') // eslint-disable-line";
