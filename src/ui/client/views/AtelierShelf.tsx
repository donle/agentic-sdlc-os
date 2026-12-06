/**
 * @file AtelierShelf.tsx
 * @description 暖光组件库货架。每个导出的零件单独放一格，方便以后按名字复用。
 */

import { useState, type ReactNode } from 'react';
import {
  BeatList,
  Bone,
  ButtonRow,
  ChoiceRow,
  Cluster,
  CodeSlip,
  CountStep,
  Crumbs,
  DialogSheet,
  EmptyNote,
  FactList,
  Fold,
  Grid,
  Hint,
  HStack,
  InkButton,
  InkText,
  Kbd,
  Lamp,
  MarkButton,
  MeterBar,
  Notice,
  Pager,
  PaperField,
  PaperLine,
  PaperNote,
  PaperSecret,
  Pin,
  Portrait,
  PortraitRow,
  ProgressRail,
  QuietLink,
  Quote,
  RecordTable,
  Rule,
  SearchPaper,
  Sheet,
  SideSheet,
  SlipRow,
  Spinner,
  Split,
  Stamp,
  StatTile,
  StepRail,
  TabStrip,
  Tag,
  Tick,
  TickSet,
  ToastNote,
  Toolbar,
  VStack,
  Well,
  WoodSlider,
} from '../../kit/atelier/index.ts';

function Piece({
  name,
  wide = false,
  children,
}: {
  name: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={wide ? 'atelier-piece is-wide' : 'atelier-piece'}>
      <span className="atelier-piece__name">{name}</span>
      {children}
    </div>
  );
}

function Group({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="atelier-group">
      <h3>{title}</h3>
      <p>{note}</p>
      <div className="atelier-catalog" style={{ marginTop: 10 }}>
        {children}
      </div>
    </section>
  );
}

export function AtelierShelf() {
  const [line, setLine] = useState('暖光工作室');
  const [note, setNote] = useState('把要说的话写在纸上。');
  const [secret, setSecret] = useState('studio');
  const [query, setQuery] = useState('验收');
  const [choice, setChoice] = useState('design');
  const [picked, setPicked] = useState<string[]>(['qa']);
  const [lamp, setLamp] = useState(true);
  const [tick, setTick] = useState(true);
  const [slider, setSlider] = useState(40);
  const [count, setCount] = useState(3);
  const [dialog, setDialog] = useState(false);
  const [side, setSide] = useState(false);
  const [toast, setToast] = useState(true);
  const [tab, setTab] = useState('did');
  const [page, setPage] = useState(2);
  const [step, setStep] = useState(1);
  const [fold, setFold] = useState<string | null>('back');
  const [tags, setTags] = useState(['需求', '界面稿']);
  const [crumb, setCrumb] = useState('工位');

  return (
    <section className="atelier atelier-shelf" id="atelier-library">
      <header className="atelier-shelf__lead">
        <h2>暖光组件库</h2>
        <p>
          每个格子是一个独立组件，从 kit/atelier
          按名字引入就能复用。多项选择摊成纸片，库里没有下拉菜单，也没有浏览器自带的输入框。
        </p>
      </header>

      <Group title="写字" note="单行、多行、口令、搜索，都是纸面。">
        <Piece name="PaperLine">
          <PaperLine value={line} onChange={setLine} ariaLabel="单行纸面" placeholder="写一行" />
        </Piece>
        <Piece name="PaperNote">
          <PaperNote
            value={note}
            onChange={setNote}
            rows={3}
            ariaLabel="多行纸面"
            placeholder="写一段"
          />
        </Piece>
        <Piece name="PaperSecret">
          <PaperSecret value={secret} onChange={setSecret} ariaLabel="口令" placeholder="口令" />
        </Piece>
        <Piece name="SearchPaper">
          <SearchPaper value={query} onChange={setQuery} />
        </Piece>
        <Piece name="PaperField" wide>
          <PaperField
            label="交回物"
            hint="短一点，让人一眼看完"
            error={line.trim() === '' ? '先写个名字' : undefined}
          >
            <PaperLine value={line} onChange={setLine} ariaLabel="交回物名称" />
          </PaperField>
        </Piece>
      </Group>

      <Group title="选择" note="单选摊开，多选逐项勾。没有下拉框。">
        <Piece name="ChoiceRow">
          <ChoiceRow
            ariaLabel="环节"
            value={choice}
            onChange={setChoice}
            options={[
              { value: 'need', label: '需求' },
              { value: 'design', label: '界面' },
              { value: 'build', label: '代码' },
            ]}
          />
        </Piece>
        <Piece name="Tick">
          <Tick checked={tick} onChange={setTick}>
            空状态也要有退路
          </Tick>
        </Piece>
        <Piece name="TickSet">
          <TickSet
            ariaLabel="要看的产出"
            values={picked}
            onChange={setPicked}
            options={[
              { value: 'pm', label: '需求' },
              { value: 'pd', label: '界面稿' },
              { value: 'qa', label: '验收' },
            ]}
          />
        </Piece>
        <Piece name="Lamp">
          <Lamp checked={lamp} onChange={setLamp} ariaLabel="台灯">
            台灯 {lamp ? '亮着' : '灭了'}
          </Lamp>
        </Piece>
        <Piece name="WoodSlider">
          <WoodSlider value={slider} onChange={setSlider} ariaLabel="进度" />
        </Piece>
        <Piece name="CountStep">
          <CountStep value={count} min={1} max={8} onChange={setCount} ariaLabel="回合数" />
        </Piece>
      </Group>

      <Group title="动作" note="按钮、图标钮、一组按钮、文字链。">
        <Piece name="InkButton">
          <ButtonRow>
            <InkButton tone="wood">交回</InkButton>
            <InkButton tone="sage">通过</InkButton>
            <InkButton tone="rose">退回</InkButton>
            <InkButton tone="quiet">留下</InkButton>
          </ButtonRow>
        </Piece>
        <Piece name="MarkButton">
          <HStack>
            <MarkButton icon="search" label="搜索" />
            <MarkButton icon="bell" label="提醒" tone="wood" />
            <MarkButton icon="close" label="关闭" tone="rose" />
          </HStack>
        </Piece>
        <Piece name="ButtonRow">
          <ButtonRow>
            <InkButton size="sm">短的</InkButton>
            <InkButton size="sm" tone="quiet">
              旁边
            </InkButton>
          </ButtonRow>
        </Piece>
        <Piece name="QuietLink">
          <QuietLink>打开这份交回</QuietLink>
        </Piece>
      </Group>

      <Group title="排开" note="纵向、横向、成簇、格子、对半、分隔、纸卡、凹槽、工具条。">
        <Piece name="VStack">
          <VStack>
            <InkText variant="label">做了</InkText>
            <InkText>画出页面和交互</InkText>
          </VStack>
        </Piece>
        <Piece name="HStack">
          <HStack>
            <Stamp>进行中</Stamp>
            <InkText variant="note">林工的桌子</InkText>
          </HStack>
        </Piece>
        <Piece name="Cluster">
          <Cluster>
            <Stamp tone="sage">已交回</Stamp>
            <Stamp tone="rose">有争执</Stamp>
            <Stamp tone="ink">等你</Stamp>
          </Cluster>
        </Piece>
        <Piece name="Grid">
          <Grid columns={2}>
            <StatTile label="回合" value="3" />
            <StatTile label="交回" value="2" />
          </Grid>
        </Piece>
        <Piece name="Split" wide>
          <Split
            start={<InkText>左边是做了什么。</InkText>}
            end={<InkText>右边是交回了什么。</InkText>}
          />
        </Piece>
        <Piece name="Rule">
          <Rule label="交到这里" />
        </Piece>
        <Piece name="Sheet" wide>
          <Sheet
            title="界面稿"
            subtitle="林工交回"
            actions={<Stamp tone="sage">已交回</Stamp>}
            footer={<QuietLink>打开</QuietLink>}
          >
            <InkText>主路径画完了，空状态还空着。</InkText>
          </Sheet>
        </Piece>
        <Piece name="Well">
          <Well>
            <InkText variant="note">凹进去的一块，托住里面的字。</InkText>
          </Well>
        </Piece>
        <Piece name="Toolbar" wide>
          <Toolbar
            start={<InkText variant="label">工位</InkText>}
            end={<InkButton size="sm">记下</InkButton>}
          />
        </Piece>
      </Group>

      <Group title="字和图" note="字阶、印、标签、数量、头像、键帽、等宽字。">
        <Piece name="InkText">
          <VStack gap={2}>
            <InkText variant="display">4.2</InkText>
            <InkText variant="title">交回</InkText>
            <InkText>正文就写这么长。</InkText>
            <InkText variant="note">附注更轻。</InkText>
          </VStack>
        </Piece>
        <Piece name="Stamp">
          <Cluster>
            <Stamp>木色</Stamp>
            <Stamp tone="sage">通过</Stamp>
            <Stamp tone="rose">退回</Stamp>
            <Stamp tone="ink">等你</Stamp>
          </Cluster>
        </Piece>
        <Piece name="Tag">
          <Cluster>
            {tags.map((tag) => (
              <Tag key={tag} onRemove={() => setTags(tags.filter((item) => item !== tag))}>
                {tag}
              </Tag>
            ))}
          </Cluster>
        </Piece>
        <Piece name="Pin">
          <HStack>
            <InkText>待看</InkText>
            <Pin count={5} />
          </HStack>
        </Piece>
        <Piece name="Portrait">
          <PortraitRow>
            <Portrait name="陈工" />
            <Portrait name="林工" />
            <Portrait name="孙工" />
          </PortraitRow>
        </Piece>
        <Piece name="Kbd">
          <HStack>
            <Kbd>Enter</Kbd>
            <InkText variant="note">送出</InkText>
          </HStack>
        </Piece>
        <Piece name="CodeSlip">
          <CodeSlip>{'npm run build:ui'}</CodeSlip>
        </Piece>
      </Group>

      <Group title="告知" note="提示、空、忙、占位、进度、计量、引用、短讯、对话纸、侧纸。">
        <Piece name="Hint">
          <Hint text="悬停或聚焦就能看见">
            <InkButton tone="quiet" size="sm">
              这是什么
            </InkButton>
          </Hint>
        </Piece>
        <Piece name="Notice">
          <Notice title="孙工退回了一处" tone="rose">
            主路径过了，空状态没有退路。
          </Notice>
        </Piece>
        <Piece name="EmptyNote">
          <EmptyNote
            title="这张桌子还空着"
            detail="任务到了才会放上纸。"
            action={<InkButton size="sm">派下去</InkButton>}
          />
        </Piece>
        <Piece name="Spinner">
          <Spinner label="正在写" />
        </Piece>
        <Piece name="Bone">
          <Bone lines={3} />
        </Piece>
        <Piece name="ProgressRail">
          <ProgressRail value={slider} label="整条流水" />
        </Piece>
        <Piece name="MeterBar">
          <MeterBar label="风险" value={62} />
        </Piece>
        <Piece name="Quote">
          <Quote by="林工">先把空状态画出来，再谈动效。</Quote>
        </Piece>
        <Piece name="ToastNote">
          {toast ? (
            <ToastNote
              title="已经记下"
              detail="放在陈工桌上了。"
              tone="sage"
              onDismiss={() => setToast(false)}
            />
          ) : (
            <InkButton size="sm" tone="quiet" onClick={() => setToast(true)}>
              再看一条短讯
            </InkButton>
          )}
        </Piece>
        <Piece name="DialogSheet">
          <InkButton onClick={() => setDialog(true)}>打开对话纸</InkButton>
          <DialogSheet
            open={dialog}
            title="要退回吗"
            onClose={() => setDialog(false)}
            footer={
              <ButtonRow>
                <InkButton tone="quiet" onClick={() => setDialog(false)}>
                  留下
                </InkButton>
                <InkButton tone="rose" onClick={() => setDialog(false)}>
                  退回
                </InkButton>
              </ButtonRow>
            }
          >
            <InkText>空状态还没有退路。退回后林工会再画一版。</InkText>
          </DialogSheet>
        </Piece>
        <Piece name="SideSheet">
          <InkButton tone="quiet" onClick={() => setSide(true)}>
            打开侧纸
          </InkButton>
          <SideSheet open={side} title="界面稿" onClose={() => setSide(false)}>
            <FactList
              items={[
                { label: '谁', value: '林工' },
                { label: '交回', value: '界面设计方案' },
              ]}
            />
          </SideSheet>
        </Piece>
      </Group>

      <Group title="走动" note="标签、路径、分页、步骤、折叠。都是摊开的按钮。">
        <Piece name="TabStrip" wide>
          <TabStrip
            ariaLabel="看哪一截"
            activeId={tab}
            onChange={setTab}
            tabs={[
              { id: 'did', label: '做了', count: 6 },
              { id: 'back', label: '交回', count: 4 },
              { id: 'clash', label: '争执', count: 1 },
            ]}
          />
        </Piece>
        <Piece name="Crumbs">
          <Crumbs
            items={[
              { label: '工作室', onClick: () => setCrumb('工作室') },
              { label: '陈工', onClick: () => setCrumb('陈工') },
              { label: crumb },
            ]}
          />
        </Piece>
        <Piece name="Pager">
          <Pager page={page} pageCount={8} onChange={setPage} />
        </Piece>
        <Piece name="StepRail" wide>
          <StepRail
            current={step}
            onSelect={setStep}
            steps={[
              { id: 'need', label: '需求' },
              { id: 'design', label: '界面' },
              { id: 'plan', label: '方案' },
              { id: 'code', label: '代码' },
              { id: 'check', label: '验收' },
            ]}
          />
        </Piece>
        <Piece name="Fold" wide>
          <Fold
            openId={fold}
            onToggle={(id) => setFold(fold === id ? null : id)}
            items={[
              { id: 'did', title: '做了什么', body: '画出页面和交互。' },
              { id: 'back', title: '交回了什么', body: '界面设计方案。' },
            ]}
          />
        </Piece>
      </Group>

      <Group title="记录" note="表、事实、数字、时间线、一条纸。">
        <Piece name="RecordTable" wide>
          <RecordTable
            rows={[
              { id: 'lin', who: '林工', paper: '界面稿' },
              { id: 'sun', who: '孙工', paper: '验收' },
            ]}
            columns={[
              { id: 'who', header: '谁', width: '80px', cell: (row) => row.who },
              { id: 'paper', header: '交回', cell: (row) => row.paper },
            ]}
          />
        </Piece>
        <Piece name="FactList">
          <FactList
            items={[
              { label: '做了', value: '验过主路径' },
              { label: '交回', value: '质量验收结论' },
            ]}
          />
        </Piece>
        <Piece name="StatTile">
          <StatTile label="还没交回" value="1" hint="周工的复盘" />
        </Piece>
        <Piece name="BeatList">
          <BeatList
            items={[
              { id: 'a', title: '派给林工', detail: '去画界面', tone: 'wood' },
              { id: 'b', title: '交回界面稿', tone: 'sage' },
              { id: 'c', title: '孙工提出争执', detail: '空状态没有退路', tone: 'rose' },
            ]}
          />
        </Piece>
        <Piece name="SlipRow" wide>
          <VStack>
            <SlipRow
              title="界面设计方案"
              meta="林工 · 已交回"
              trailing={<Stamp tone="sage">打开</Stamp>}
            />
            <SlipRow
              title="质量验收结论"
              meta="孙工 · 等你看"
              onClick={() => setSide(true)}
              trailing={<Stamp tone="rose">争执</Stamp>}
            />
          </VStack>
        </Piece>
      </Group>
    </section>
  );
}
