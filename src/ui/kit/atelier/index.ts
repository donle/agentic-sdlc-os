/**
 * @file index.ts
 * @description 暖光组件库出口。每个名字对应 atelier/ 里的一个独立文件。
 *
 * 引入：
 *   import { Sheet, Stamp, PaperLine } from '../kit/atelier/index.ts';
 *
 * 库里没有下拉菜单。多项选择用 ChoiceRow 或 TickSet，把选项摊开。
 * 文本用纸面，不用 input / textarea / select / range。
 */

export { PaperLine } from './PaperLine.tsx';
export { PaperNote } from './PaperNote.tsx';
export { PaperSecret } from './PaperSecret.tsx';
export { SearchPaper } from './SearchPaper.tsx';
export { PaperField } from './PaperField.tsx';
export { ChoiceRow } from './ChoiceRow.tsx';
export { Tick } from './Tick.tsx';
export { TickSet } from './TickSet.tsx';
export { Lamp } from './Lamp.tsx';
export { WoodSlider } from './WoodSlider.tsx';
export { CountStep } from './CountStep.tsx';

export { InkButton } from './InkButton.tsx';
export { MarkButton } from './MarkButton.tsx';
export { ButtonRow } from './ButtonRow.tsx';
export { QuietLink } from './QuietLink.tsx';

export { VStack } from './VStack.tsx';
export { HStack } from './HStack.tsx';
export { Cluster } from './Cluster.tsx';
export { Grid } from './Grid.tsx';
export { Split } from './Split.tsx';
export { Rule } from './Rule.tsx';
export { Sheet } from './Sheet.tsx';
export { Well } from './Well.tsx';
export { Toolbar } from './Toolbar.tsx';

export { InkText } from './InkText.tsx';
export { Stamp } from './Stamp.tsx';
export { Tag } from './Tag.tsx';
export { Pin } from './Pin.tsx';
export { Portrait } from './Portrait.tsx';
export { PortraitRow } from './PortraitRow.tsx';
export { Kbd } from './Kbd.tsx';
export { CodeSlip } from './CodeSlip.tsx';

export { Hint } from './Hint.tsx';
export { Notice } from './Notice.tsx';
export { EmptyNote } from './EmptyNote.tsx';
export { Spinner } from './Spinner.tsx';
export { Bone } from './Bone.tsx';
export { ProgressRail } from './ProgressRail.tsx';
export { MeterBar } from './MeterBar.tsx';
export { Quote } from './Quote.tsx';
export { ToastNote } from './ToastNote.tsx';
export { DialogSheet } from './DialogSheet.tsx';
export { SideSheet } from './SideSheet.tsx';

export { TabStrip, type TabPiece } from './TabStrip.tsx';
export { Crumbs } from './Crumbs.tsx';
export { Pager } from './Pager.tsx';
export { StepRail } from './StepRail.tsx';
export { Fold } from './Fold.tsx';

export { RecordTable, type RecordColumn } from './RecordTable.tsx';
export { FactList } from './FactList.tsx';
export { StatTile } from './StatTile.tsx';
export { BeatList } from './BeatList.tsx';
export { SlipRow } from './SlipRow.tsx';

export { type AtelierOption } from './shared.tsx';
