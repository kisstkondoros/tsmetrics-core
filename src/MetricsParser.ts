import { readFileSync } from "fs";
import { API } from "typescript/sync";
import {
  type BinaryExpression,
  type CallExpression,
  type Identifier,
  type IfStatement,
  type Node,
  type ScriptTarget,
  type SourceFile,
  SyntaxKind,
} from "typescript/ast";

import { MetricsModel, IMetricsModel, CollectorType } from "./MetricsModel";
import { IMetricsConfiguration, MetricsConfiguration } from "./MetricsConfiguration";

interface CodeMetricsTsExpression {
  __code_metrics_ignore?: boolean;
}

export interface IMetricsParseResult {
  file: string;
  metrics: IMetricsModel;
}

export interface IMetricsParser {
  getMetrics(
    fileName: string,
    configuration: IMetricsConfiguration,
    target?: ScriptTarget,
  ): IMetricsParseResult;
  getMetricsFromText(
    fileName: string,
    content: string,
    configuration: IMetricsConfiguration,
    target?: ScriptTarget,
  ): IMetricsParseResult;
}

export class MetricsParserImpl implements IMetricsParser {
  public getMetrics(
    fileName: string,
    configuration: IMetricsConfiguration,
    target?: ScriptTarget,
  ): IMetricsParseResult {
    const content = readFileSync(fileName);
    return this.getMetricsFromText(fileName, content.toString(), configuration, target);
  }

  public getMetricsFromText(
    fileName: string,
    content: string,
    configuration: IMetricsConfiguration,
    _target?: ScriptTarget,
  ): IMetricsParseResult {
    const api = new API();
    try {
      const retained = api.createSourceFile(fileName, content);
      try {
        const sourceFile = retained.sourceFile;
        const metricsVisitor = new MetricsVisitor(sourceFile);
        const metricsModel = new TreeWalker(metricsVisitor, configuration).walk(sourceFile);
        return { file: fileName, metrics: metricsModel };
      } finally {
        retained.dispose();
      }
    } finally {
      api.close();
    }
  }
}
export let MetricsParser: IMetricsParser = new MetricsParserImpl();

export interface IMetricsVisitor {
  currentModel: IMetricsModel;
  visit(node: Node, complexity: number, description: string, visible?: boolean): MetricsModel;
}

class MetricsVisitor implements IMetricsVisitor {
  sourceFile: SourceFile;
  public currentModel!: MetricsModel;
  constructor(sourceFile: SourceFile) {
    this.sourceFile = sourceFile;
  }
  visit(
    node: Node,
    complexity: number,
    description: string,
    visible: boolean = false,
  ): MetricsModel {
    const start = node.getStart(this.sourceFile);
    let { line, character } = this.sourceFile.getLineAndCharacterOfPosition(start);
    const collectorType: CollectorType = node.kind === SyntaxKind.ClassDeclaration ? "MAX" : "SUM";
    let result: MetricsModel = new MetricsModel(
      start,
      node.getEnd(),
      node.getText(this.sourceFile),
      line + 1,
      character + 1,
      complexity,
      description,
      true,
      visible,
      collectorType,
    );
    this.currentModel.children.push(result);
    return result;
  }
}

type ResolvedMetricsConfiguration = Omit<typeof MetricsConfiguration, "IgnoredFunctionNames"> & {
  IgnoredFunctionNames?: string[] | null;
};

export class TreeWalker {
  visitor: IMetricsVisitor;
  configuration: ResolvedMetricsConfiguration;

  constructor(visitor: IMetricsVisitor, configuration: IMetricsConfiguration) {
    this.visitor = visitor;
    this.configuration = { ...MetricsConfiguration, ...configuration };
  }

  protected visitNode(node: Node, parent: MetricsModel) {
    this.visitor.currentModel = parent;
    let generatedLens = this.getLens(node);
    if (generatedLens && (node as CodeMetricsTsExpression).__code_metrics_ignore) {
      generatedLens.complexity = 0;
    }
    let updatedParent = parent;
    if (generatedLens && generatedLens.visible) {
      updatedParent = generatedLens;
    }

    this.walkChildren(node, updatedParent);
  }

  protected getLens(node: Node): MetricsModel | undefined {
    let generatedLens: MetricsModel | undefined;
    switch (node.kind) {
      case SyntaxKind.AnyKeyword:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.AnyKeyword,
          this.configuration.AnyKeywordDescription,
        );
        break;

      case SyntaxKind.ArrayBindingPattern:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ArrayBindingPattern,
          this.configuration.ArrayBindingPatternDescription,
        );
        break;

      case SyntaxKind.ArrayLiteralExpression:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ArrayLiteralExpression,
          this.configuration.ArrayLiteralExpressionDescription,
        );
        break;

      case SyntaxKind.ArrowFunction:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ArrowFunction,
          this.configuration.ArrowFunctionDescription,
          this.configuration.MetricsForArrowFunctionsToggled,
        );
        break;

      case SyntaxKind.BinaryExpression:
        let binaryExpression = <BinaryExpression>node;
        if (
          binaryExpression.operatorToken.kind == SyntaxKind.AmpersandAmpersandToken ||
          binaryExpression.operatorToken.kind == SyntaxKind.BarBarToken
        ) {
          generatedLens = this.visitor.visit(
            node,
            this.configuration.BinaryExpression,
            this.configuration.BinaryExpressionDescription,
          );
        } else if (
          binaryExpression.operatorToken.kind == SyntaxKind.AmpersandToken ||
          binaryExpression.operatorToken.kind == SyntaxKind.BarToken
        ) {
          generatedLens = this.visitor.visit(
            node,
            this.configuration.BitwiseOperationExpression,
            this.configuration.BitwiseOperationExpressionDescription,
          );
        }
        break;
      case SyntaxKind.QuestionQuestionEqualsToken:
      case SyntaxKind.QuestionQuestionToken:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.QuestionQuestionExpression,
          this.configuration.QuestionQuestionExpressionDescription,
        );
        break;
      case SyntaxKind.BindingElement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.BindingElement,
          this.configuration.BindingElementDescription,
        );
        break;

      case SyntaxKind.Block:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.Block,
          this.configuration.BlockDescription,
        );
        break;

      case SyntaxKind.BreakStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.BreakStatement,
          this.configuration.BreakStatementDescription,
        );
        break;

      case SyntaxKind.CallExpression:
        const callExpression = node as CallExpression;
        const expression = callExpression.expression;
        generatedLens = this.visitor.visit(
          node,
          this.configuration.CallExpression,
          this.configuration.CallExpressionDescription,
        );
        if (generatedLens && expression && expression.kind == SyntaxKind.Identifier) {
          const functionName = (expression as Identifier).text;
          const ignoredFunctionNames = this.configuration.IgnoredFunctionNames || [];
          if (ignoredFunctionNames.includes(functionName)) {
            callExpression.arguments.forEach(
              (argument) => ((argument as CodeMetricsTsExpression).__code_metrics_ignore = true),
            );
          }
        }
        break;

      case SyntaxKind.CallSignature:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.CallSignature,
          this.configuration.CallSignatureDescription,
        );
        break;

      case SyntaxKind.CaseClause:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.CaseClause,
          this.configuration.CaseClauseDescription,
        );
        break;

      case SyntaxKind.ClassDeclaration:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ClassDeclaration,
          this.configuration.ClassDeclarationDescription,
          this.configuration.MetricsForClassDeclarationsToggled,
        );
        break;

      case SyntaxKind.CatchClause:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.CatchClause,
          this.configuration.CatchClauseDescription,
        );
        break;

      case SyntaxKind.ConditionalExpression:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ConditionalExpression,
          this.configuration.ConditionalExpressionDescription,
        );
        break;

      case SyntaxKind.Constructor:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.Constructor,
          this.configuration.ConstructorDescription,
          this.configuration.MetricsForConstructorsToggled,
        );
        break;

      case SyntaxKind.ConstructorType:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ConstructorType,
          this.configuration.ConstructorTypeDescription,
        );
        break;

      case SyntaxKind.ContinueStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ContinueStatement,
          this.configuration.ContinueStatementDescription,
        );
        break;

      case SyntaxKind.DebuggerStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.DebuggerStatement,
          this.configuration.DebuggerStatementDescription,
        );
        break;

      case SyntaxKind.DefaultClause:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.DefaultClause,
          this.configuration.DefaultClauseDescription,
        );
        break;

      case SyntaxKind.DoStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.DoStatement,
          this.configuration.DoStatementDescription,
        );
        break;

      case SyntaxKind.ElementAccessExpression:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ElementAccessExpression,
          this.configuration.ElementAccessExpressionDescription,
        );
        break;

      case SyntaxKind.EnumDeclaration:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.EnumDeclaration,
          this.configuration.EnumDeclarationDescription,
          this.configuration.MetricsForEnumDeclarationsToggled,
        );
        break;

      case SyntaxKind.ExportAssignment:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ExportAssignment,
          this.configuration.ExportAssignmentDescription,
        );
        break;

      case SyntaxKind.ExpressionStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ExpressionStatement,
          this.configuration.ExportAssignmentDescription,
        );
        break;

      case SyntaxKind.ForStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ForStatement,
          this.configuration.ForStatementDescription,
        );
        break;

      case SyntaxKind.ForInStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ForInStatement,
          this.configuration.ForInStatementDescription,
        );
        break;

      case SyntaxKind.ForOfStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ForOfStatement,
          this.configuration.ForOfStatementDescription,
        );
        break;

      case SyntaxKind.FunctionDeclaration:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.FunctionDeclaration,
          this.configuration.FunctionDeclarationDescription,
          this.configuration.MetricsForFunctionDeclarationsToggled,
        );
        break;

      case SyntaxKind.FunctionExpression:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.FunctionExpression,
          this.configuration.FunctionExpressionDescription,
          this.configuration.MetricsForFunctionExpressionsToggled,
        );
        break;

      case SyntaxKind.FunctionType:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.FunctionType,
          this.configuration.FunctionTypeDescription,
        );
        break;

      case SyntaxKind.GetAccessor:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.GetAccessor,
          this.configuration.GetAccessorDescription,
          this.configuration.MetricsForFunctionExpressionsToggled,
        );
        break;

      case SyntaxKind.Identifier:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.Identifier,
          this.configuration.IdentifierDescription,
        );
        break;

      case SyntaxKind.IfStatement:
        let ifNode = <IfStatement>node;
        if (ifNode.elseStatement) {
          generatedLens = this.visitor.visit(
            ifNode,
            this.configuration.IfWithElseStatement,
            this.configuration.IfWithElseStatementDescription,
          );
        } else {
          generatedLens = this.visitor.visit(
            ifNode,
            this.configuration.IfStatement,
            this.configuration.IfStatementDescription,
          );
        }
        break;

      case SyntaxKind.ImportDeclaration:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ImportDeclaration,
          this.configuration.ImportDeclarationDescription,
        );
        break;

      case SyntaxKind.ImportEqualsDeclaration:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ImportEqualsDeclaration,
          this.configuration.ImportEqualsDeclarationDescription,
        );
        break;

      case SyntaxKind.IndexSignature:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.IndexSignature,
          this.configuration.IndexSignatureDescription,
        );
        break;

      case SyntaxKind.InterfaceDeclaration:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.InterfaceDeclaration,
          this.configuration.InterfaceDeclarationDescription,
        );
        break;

      case SyntaxKind.JsxElement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.JsxElement,
          this.configuration.JsxElementDescription,
        );
        break;

      case SyntaxKind.JsxSelfClosingElement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.JsxSelfClosingElement,
          this.configuration.JsxSelfClosingElementDescription,
        );
        break;

      case SyntaxKind.LabeledStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.LabeledStatement,
          this.configuration.LabeledStatementDescription,
        );
        break;

      case SyntaxKind.MethodDeclaration:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.MethodDeclaration,
          this.configuration.MethodDeclarationDescription,
          this.configuration.MetricsForMethodDeclarationsToggled,
        );
        break;

      case SyntaxKind.MethodSignature:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.MethodSignature,
          this.configuration.MethodSignatureDescription,
        );
        break;

      case SyntaxKind.ModuleDeclaration:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ModuleDeclaration,
          this.configuration.ModuleDeclarationDescription,
        );
        break;

      case SyntaxKind.NamedImports:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.NamedImports,
          this.configuration.NamedImportsDescription,
        );
        break;

      case SyntaxKind.NamespaceImport:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.NamespaceImport,
          this.configuration.NamespaceImportDescription,
        );
        break;

      case SyntaxKind.NewExpression:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.NewExpression,
          this.configuration.NewExpressionDescription,
        );
        break;

      case SyntaxKind.ObjectBindingPattern:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ObjectBindingPattern,
          this.configuration.ObjectBindingPatternDescription,
        );
        break;

      case SyntaxKind.ObjectLiteralExpression:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ObjectLiteralExpression,
          this.configuration.ObjectLiteralExpressionDescription,
        );
        break;

      case SyntaxKind.Parameter:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.Parameter,
          this.configuration.ParameterDescription,
        );
        break;

      case SyntaxKind.PostfixUnaryExpression:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.PostfixUnaryExpression,
          this.configuration.PostfixUnaryExpressionDescription,
        );
        break;

      case SyntaxKind.PrefixUnaryExpression:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.PrefixUnaryExpression,
          this.configuration.PrefixUnaryExpressionDescription,
        );
        break;

      case SyntaxKind.PropertyAccessExpression:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.PropertyAccessExpression,
          this.configuration.PropertyAccessExpressionDescription,
        );
        break;

      case SyntaxKind.PropertyAssignment:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.PropertyAssignment,
          this.configuration.PropertyAssignmentDescription,
        );
        break;

      case SyntaxKind.PropertyDeclaration:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.PropertyDeclaration,
          this.configuration.PropertyDeclarationDescription,
        );
        break;

      case SyntaxKind.PropertySignature:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.PropertySignature,
          this.configuration.PropertySignatureDescription,
        );
        break;

      case SyntaxKind.RegularExpressionLiteral:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.RegularExpressionLiteral,
          this.configuration.RegularExpressionLiteralDescription,
        );
        break;

      case SyntaxKind.ReturnStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ReturnStatement,
          this.configuration.ReturnStatementDescription,
        );
        break;

      case SyntaxKind.SetAccessor:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.SetAccessor,
          this.configuration.SetAccessorDescription,
          this.configuration.MetricsForFunctionExpressionsToggled,
        );
        break;

      case SyntaxKind.SourceFile:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.SourceFile,
          this.configuration.SourceFileDescription,
        );
        break;

      case SyntaxKind.StringLiteral:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.StringLiteral,
          this.configuration.StringLiteralDescription,
        );
        break;

      case SyntaxKind.SwitchStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.SwitchStatement,
          this.configuration.SwitchStatementDescription,
        );
        break;

      case SyntaxKind.TemplateExpression:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.TemplateExpression,
          this.configuration.TemplateExpressionDescription,
        );
        break;

      case SyntaxKind.ThrowStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.ThrowStatement,
          this.configuration.ThrowStatementDescription,
        );
        break;

      case SyntaxKind.TryStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.TryStatement,
          this.configuration.TryStatementDescription,
        );
        break;

      case SyntaxKind.TypeAssertionExpression:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.TypeAssertionExpression,
          this.configuration.TypeAssertionExpressionDescription,
        );
        break;

      case SyntaxKind.TypeLiteral:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.TypeLiteral,
          this.configuration.TypeLiteralDescription,
        );
        break;

      case SyntaxKind.TypeReference:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.TypeReference,
          this.configuration.TypeReferenceDescription,
        );
        break;

      case SyntaxKind.VariableDeclaration:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.VariableDeclaration,
          this.configuration.VariableDeclarationDescription,
        );
        break;

      case SyntaxKind.VariableStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.VariableStatement,
          this.configuration.VariableStatementDescription,
        );
        break;

      case SyntaxKind.WhileStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.WhileStatement,
          this.configuration.WhileStatementDescription,
        );
        break;

      case SyntaxKind.WithStatement:
        generatedLens = this.visitor.visit(
          node,
          this.configuration.WithStatement,
          this.configuration.WithStatementDescription,
        );
        break;

      default:
        break;
    }
    return generatedLens;
  }

  public walk(node: Node): MetricsModel {
    const sourceFile = node.getSourceFile();
    const start = node.getStart(sourceFile);
    let { line, character } = sourceFile.getLineAndCharacterOfPosition(start);
    let result: MetricsModel = new MetricsModel(
      start,
      node.getEnd(),
      node.getText(sourceFile),
      line + 1,
      character + 1,
      0,
      "Collector",
      false,
      false,
      "SUM",
    );
    this.visitNode(node, result);
    return result;
  }

  protected walkChildren(node: Node, parent: MetricsModel) {
    node.forEachChild((child) => {
      this.visitNode(child, parent);
    });
  }
}
