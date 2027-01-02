// Finds text that can outgrow the box it stands in: a box with a fixed width and height
// keeps its size with large text, while the text inside grows (#3199). In a column with only
// a fixed width, the text is cut at the side or split.
import ts from 'typescript';

export type BoxedText = { line: number; text: string; capped: boolean };

type Side = 'width' | 'height';

const isFixed = (object: ts.ObjectLiteralExpression, sides: readonly Side[]): boolean => {
  const value = (name: string) => {
    const property = object.properties.find((each) => each.name?.getText() === name);
    return property && ts.isPropertyAssignment(property) ? property.initializer.getText() : property?.getText();
  };
  return sides.map(value).every((side) => side !== undefined && !/%|auto/.test(side));
};

/** Each `<Text>` in or inside an element whose style, in this file, has all the `sides` fixed. */
export function textsInFixedBoxes(source: string, sides: readonly Side[] = ['width', 'height']): BoxedText[] {
  const file = ts.createSourceFile('source.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const fixedStyles = new Set<string>();
  const found: BoxedText[] = [];

  const collectStyles = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node) && ts.isObjectLiteralExpression(node.initializer) && isFixed(node.initializer, sides)) {
      fixedStyles.add(node.name.getText());
    }
    ts.forEachChild(node, collectStyles);
  };

  const hasFixedStyle = (node: ts.Node): boolean =>
    (ts.isPropertyAccessExpression(node) && node.expression.getText() === 'styles' && fixedStyles.has(node.name.text)) ||
    (ts.isObjectLiteralExpression(node) && isFixed(node, sides)) ||
    (ts.forEachChild(node, (child) => hasFixedStyle(child) || undefined) ?? false);

  const visit = (node: ts.Node, inBox: boolean) => {
    let boxed = inBox;
    if (ts.isJsxElement(node)) {
      const { openingElement } = node;
      const style = openingElement.attributes.properties.find((attribute) => attribute.name?.getText() === 'style');
      boxed = inBox || (style !== undefined && hasFixedStyle(style));
      if (/Text$/.test(openingElement.tagName.getText())) {
        if (boxed) {
          found.push({
            line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1,
            text: node.children.map((child) => child.getText()).join('').trim(),
            capped: /maxFontSizeMultiplier=|allowFontScaling=\{false\}/.test(openingElement.getText()),
          });
        }
        return;
      }
    }
    ts.forEachChild(node, (child) => visit(child, boxed));
  };

  collectStyles(file);
  visit(file, false);
  return found;
}
