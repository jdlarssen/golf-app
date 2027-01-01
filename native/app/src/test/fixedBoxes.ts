// Finds text that can outgrow the box it stands in: a box with a fixed width and height
// keeps its size with large text, while the text inside grows (#3199).
import ts from 'typescript';

export type BoxedText = { line: number; text: string; capped: boolean };

const isFixed = (object: ts.ObjectLiteralExpression): boolean => {
  const value = (name: string) => {
    const property = object.properties.find((each) => each.name?.getText() === name);
    return property && ts.isPropertyAssignment(property) ? property.initializer.getText() : property?.getText();
  };
  const sides = [value('width'), value('height')];
  return sides.every((side) => side !== undefined && !/%|auto/.test(side));
};

/** Each `<Text>` inside an element whose style, in this file, has both a fixed width and a fixed height. */
export function textsInFixedBoxes(source: string): BoxedText[] {
  const file = ts.createSourceFile('source.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const fixedStyles = new Set<string>();
  const found: BoxedText[] = [];

  const collectStyles = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node) && ts.isObjectLiteralExpression(node.initializer) && isFixed(node.initializer)) {
      fixedStyles.add(node.name.getText());
    }
    ts.forEachChild(node, collectStyles);
  };

  const hasFixedStyle = (node: ts.Node): boolean =>
    (ts.isPropertyAccessExpression(node) && node.expression.getText() === 'styles' && fixedStyles.has(node.name.text)) ||
    (ts.isObjectLiteralExpression(node) && isFixed(node)) ||
    (ts.forEachChild(node, (child) => hasFixedStyle(child) || undefined) ?? false);

  const visit = (node: ts.Node, inBox: boolean) => {
    let boxed = inBox;
    if (ts.isJsxElement(node)) {
      const { openingElement } = node;
      if (/Text$/.test(openingElement.tagName.getText())) {
        if (inBox) {
          found.push({
            line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1,
            text: node.children.map((child) => child.getText()).join('').trim(),
            capped: /maxFontSizeMultiplier=|allowFontScaling=\{false\}/.test(openingElement.getText()),
          });
        }
        return;
      }
      const style = openingElement.attributes.properties.find((attribute) => attribute.name?.getText() === 'style');
      boxed = inBox || (style !== undefined && hasFixedStyle(style));
    }
    ts.forEachChild(node, (child) => visit(child, boxed));
  };

  collectStyles(file);
  visit(file, false);
  return found;
}
