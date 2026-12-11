--------------------------- MODULE MdJsonConversion ---------------------------
EXTENDS Naturals, Sequences, FiniteSets, TLC

\* Abstract model of the Markdown -> JSON conversion performed by
\* scripts/md-data-to-json.mjs, checked with TLC on a bounded document alphabet.
\*
\* A document is a sequence of blocks. The converter folds the processed prefix into a tree
\* whose nodes have a key, an ordered child list, and ordered leaves. Two independent readers
\* observe the same document:
\*
\*   - the Markdown reader walks the flat block sequence and keeps a heading stack;
\*   - the JSON reader walks the converted tree recursively.
\*
\* The invariants compare both observations after every conversion step, so TLC checks every
\* prefix of every document in the bound, not only the final result:
\*
\*   ReaderObservesSame  the full observation (section keys and leaf entries) is identical
\*   StructureMatches    the section tree (child key sequences per path) is identical
\*   NoContentLost      every leaf entry observed in Markdown still exists in JSON
\*
\* The alphabet covers every block kind the converter handles: heading levels 1-2, paragraphs,
\* list items, candidate-value enumerations (the 候选值 key, spelled ASCII here because TLA+
\* string literals are ASCII), tables, and code fences.

CONSTANTS MaxLen, Values

EnumValues == {<< "a" >>, << "a", "b" >>}

BlockAt(p) ==
  {[kind |-> "heading", level |-> 1, text |-> "h1_" \o ToString(p)]}
  \cup {[kind |-> "heading", level |-> 2, text |-> "h2_" \o ToString(p)]}
  \cup {[kind |-> "text", text |-> v] : v \in Values}
  \cup {[kind |-> "item", text |-> v] : v \in Values}
  \cup {[kind |-> "enum", key |-> "candidate_values", values |-> v] : v \in EnumValues}
  \cup {[kind |-> "table", rows |-> << <<v>> >>] : v \in Values}
  \cup {[kind |-> "code", lang |-> "bash", text |-> v] : v \in Values}

Blocks == UNION {BlockAt(p) : p \in 1..MaxLen}

RECURSIVE Prefix(_, _)
Prefix(seq, n) ==
  IF n = 0 \/ seq = <<>>
  THEN <<>>
  ELSE <<Head(seq)>> \o Prefix(Tail(seq), n - 1)

\* A document is valid when no heading jumps more than one level (the parser reports such a
\* document as unparsable instead of guessing), so the first heading must be level 1.
RECURSIVE ValidAt(_, _)
ValidAt(seq, stack) ==
  IF seq = <<>>
  THEN TRUE
  ELSE IF Head(seq).kind = "heading"
       THEN Head(seq).level <= Len(stack) + 1
            /\ ValidAt(Tail(seq), Prefix(stack, Head(seq).level - 1) \o <<Head(seq).level>>)
       ELSE ValidAt(Tail(seq), stack)

Documents ==
  {<<>>} \cup
  UNION {
    {s \in [1..n -> Blocks] :
        (\A p \in 1..n : s[p] \in BlockAt(p)) /\ ValidAt(s, <<>>)}
    : n \in 1..MaxLen}

\* The heading stack after a prefix: the section path a reader is inside.
RECURSIVE StackOf(_)
StackOf(seq) ==
  IF seq = <<>>
  THEN <<>>
  ELSE LET stack == StackOf(Tail(seq))
       IN IF Head(seq).kind = "heading"
          THEN Prefix(stack, Head(seq).level - 1) \o <<Head(seq).text>>
          ELSE stack

-------------------------------------------------------------------------------
\* Observations
-------------------------------------------------------------------------------

EmptyView == [children |-> <<>>, entries |-> <<>>]
EmptyObs == [path \in {} |-> EmptyView]

Get(obs, path) == IF path \in DOMAIN obs THEN obs[path] ELSE EmptyView

LeafKey(block) ==
  CASE block.kind = "text" -> "$text"
    [] block.kind = "item" -> "$list"
    [] block.kind = "table" -> "$table"
    [] block.kind = "code" -> "$code"
    [] OTHER -> block.key

LeafValue(block) ==
  CASE block.kind = "text" -> block.text
    [] block.kind = "item" -> block.text
    [] block.kind = "table" -> block.rows
    [] block.kind = "code" -> [lang |-> block.lang, text |-> block.text]
    [] OTHER -> block.values

\* Markdown reader: append a section key or a leaf entry at the current path.
\* The function is rebuilt explicitly because TLC cannot EXCEPT-update a sequence-valued key.
AddView(obs, path, block) ==
  LET view == Get(obs, path)
      next == IF block.kind = "heading"
              THEN [view EXCEPT !.children = Append(@, block.text)]
              ELSE [view EXCEPT !.entries = Append(@, [key |-> LeafKey(block), value |-> LeafValue(block)])]
  IN [p \in DOMAIN obs \cup {path} |-> IF p = path THEN next ELSE obs[p]]

\* Converter: insert a child section or a leaf into the tree.
RECURSIVE HeadIndex(_, _)
HeadIndex(seq, key) ==
  IF Head(seq).key = key THEN 1 ELSE 1 + HeadIndex(Tail(seq), key)

RECURSIVE AddChild(_, _, _), AddLeaf(_, _, _, _)
AddChild(node, path, key) ==
  IF path = <<>>
  THEN [node EXCEPT !.children = Append(@, [key |-> key, leaves |-> <<>>, children |-> <<>>])]
  ELSE LET i == HeadIndex(node.children, Head(path))
       IN [node EXCEPT !.children[i] = AddChild(node.children[i], Tail(path), key)]
AddLeaf(node, path, key, value) ==
  IF path = <<>>
  THEN [node EXCEPT !.leaves = Append(@, [key |-> key, value |-> value])]
  ELSE LET i == HeadIndex(node.children, Head(path))
       IN [node EXCEPT !.children[i] = AddLeaf(node.children[i], Tail(path), key, value)]

AddTree(node, path, block) ==
  IF block.kind = "heading"
  THEN AddChild(node, path, block.text)
  ELSE AddLeaf(node, path, LeafKey(block), LeafValue(block))

Root == [key |-> "$root", leaves |-> <<>>, children |-> <<>>]

\* JSON reader: recursively collect the observation of a subtree.
\* Merge is explicit because TLC keeps the union of two functions as a set, not a function.
Merge(f, g) == [x \in DOMAIN f \cup DOMAIN g |-> IF x \in DOMAIN g THEN g[x] ELSE f[x]]

RECURSIVE JsonView(_, _), MergeChildren(_, _, _)
JsonView(node, path) ==
  Merge(
    [p \in {path} |-> [children |-> [i \in 1..Len(node.children) |-> node.children[i].key],
                       entries |-> node.leaves]],
    MergeChildren(node, path, 1))
MergeChildren(node, path, i) ==
  IF i > Len(node.children)
  THEN EmptyObs
  ELSE Merge(JsonView(node.children[i], Append(path, node.children[i].key)),
             MergeChildren(node, path, i + 1))

-------------------------------------------------------------------------------
\* State machine: convert one block per step, observing both representations
-------------------------------------------------------------------------------

VARIABLES doc, pos, md, tree

vars == <<doc, pos, md, tree>>

Init ==
  /\ doc \in Documents
  /\ pos = 0
  /\ md = EmptyObs
  /\ tree = Root

Process ==
  /\ pos < Len(doc)
  /\ LET prefix == Prefix(doc, pos)
         block == doc[pos + 1]
         stack == StackOf(prefix)
         path == IF block.kind = "heading" THEN Prefix(stack, block.level - 1) ELSE stack
     IN /\ md' = AddView(md, path, block)
        /\ tree' = AddTree(tree, path, block)
        /\ pos' = pos + 1
        /\ doc' = doc

Finish ==
  /\ pos = Len(doc)
  /\ UNCHANGED vars

Next == Process \/ Finish
Spec == Init /\ [][Next]_vars

-------------------------------------------------------------------------------
\* Invariants
-------------------------------------------------------------------------------

RECURSIVE Count(_, _)
Count(seq, value) ==
  IF seq = <<>>
  THEN 0
  ELSE (IF Head(seq) = value THEN 1 ELSE 0) + Count(Tail(seq), value)

AllPaths == DOMAIN md \cup DOMAIN JsonView(tree, <<>>)

ReaderObservesSame ==
  \A path \in AllPaths : Get(md, path) = Get(JsonView(tree, <<>>), path)

StructureMatches ==
  \A path \in AllPaths : Get(md, path).children = Get(JsonView(tree, <<>>), path).children

NoContentLost ==
  \A path \in AllPaths :
    LET fromMd == Get(md, path).entries
        fromJson == Get(JsonView(tree, <<>>), path).entries
    IN \A i \in 1..Len(fromMd) : Count(fromMd, fromMd[i]) <= Count(fromJson, fromMd[i])

=============================================================================
