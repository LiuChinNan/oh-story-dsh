#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Trellis Brainstorm V2.0 - Core Runner
實作完整的 Step -1 到 Step 8 流程
"""

import os
import sys
import subprocess
import json
import re
import yaml
from datetime import datetime

# ANSI Colors
GREEN = "\033[0;32m"
YELLOW = "\033[0;33m"
BLUE = "\033[0;34m"
RED = "\033[0;31m"
RESET = "\033[0m"
BOLD = "\033[1m"


class BrainstormRunner:
    def __init__(self, topic, project_root):
        self.topic = topic
        self.project_root = project_root
        self.team_structure = None
        self.skip_roundtable = False
        self.task_dir = None
        self.prd_file = None
        self.complexity = None

    def run(self):
        """執行完整 V2.0 流程"""
        self.step_minus_one()
        self.step_zero()
        self.step_one()
        self.step_two()
        self.step_three()
        self.step_four()
        self.step_four_point_five()
        self.step_five()
        self.step_six()
        self.step_seven()
        self.step_eight()

    def step_minus_one(self):
        """Step -1: Master Pre-Flight"""
        print(f"{BLUE}=== Step -1: Master Pre-Flight {RESET}")
        print()
        team_yaml = os.path.join(self.project_root, "TEAM.yaml")
        if os.path.exists(team_yaml):
            with open(team_yaml, "r", encoding="utf-8") as f:
                self.team_structure = yaml.safe_load(f)
            print(f"{GREEN}✅ 成功載入團隊定義{RESET}")
            print()
            global_personas = self.team_structure.get("global_union_personas", [])
            local_personas = self.team_structure.get("local_master_personas", [])
            total = len(global_personas) + len(local_personas)
            print(f"**Global Union Personas ({len(global_personas)} 位):**")
            for i, p in enumerate(global_personas, 1):
                print(f"  {i}. {p['name']}")
            if local_personas:
                print(f"**Local Master Personas ({len(local_personas)} 位):**")
                for i, p in enumerate(local_personas, 1):
                    print(f"  {i}. {p['name']}")
            print("-" * 20)
            print(f"共 {total} 位大師將參與本次視角驅動的 thought 旅程")
        else:
            print(f"{YELLOW}⚠️ 警告：未找到 TEAM.yaml{RESET}")
            print("本次 brainstorm 將跳過 Persona Roundtable")
            self.skip_roundtable = True
        print()

    def step_zero(self):
        """Step 0: Ensure Task Exists"""
        print(f"{BLUE}=== Step 0: Ensure Task Exists {RESET}")
        print()
        slug = (
            datetime.now().strftime("%m-%d-")
            + "-".join(self.topic.lower().split())[:30]
        )
        task_root = os.path.join(self.project_root, ".trellis", "tasks")
        os.makedirs(task_root, exist_ok=True)
        subprocess.run(
            [
                "python3",
                os.path.join(self.project_root, ".trellis", "scripts", "task.py"),
                "create",
                f"brainstorm: {self.topic}",
                "--slug",
                slug,
            ],
            check=True,
        )
        current_task_file = os.path.join(self.project_root, ".trellis", ".current-task")
        if os.path.exists(current_task_file):
            with open(current_task_file, "r") as f:
                self.task_dir = f.read().strip()
        if not self.task_dir:
            raise RuntimeError("Failed to retrieve task directory from .current-task")
        self.prd_file = os.path.join(self.task_dir, "prd.md")
        print(f"{GREEN}✅ 任務目錄建立完成{RESET}")
        print(f"   目錄：{self.task_dir}")
        print()

    def step_one(self):
        """Step 1: Auto-Context"""
        print(f"{BLUE}=== Step 1: Auto-Context {RESET}")
        print()
        print("🔍 **自動收集背景資訊...**")
        print()
        what_i_know = []
        technical_notes = []
        if os.path.exists(os.path.join(self.project_root, "package.json")):
            with open(
                os.path.join(self.project_root, "package.json"), "r", encoding="utf-8"
            ) as f:
                pkg = json.load(f)
                framework = pkg.get("name", "N/A")
                print(f"   ✅ 前端專案 (名稱：{framework})")
                what_i_know.append(f"- 前端專案：{framework}")
        if os.path.exists(os.path.join(self.project_root, "composer.json")):
            print(f"   ✅ PHP 專案")
            what_i_know.append("- PHP 專案")
        if os.path.exists(os.path.join(self.project_root, "requirements.txt")):
            print(f"   ✅ Python 專案 (requirements.txt)")
            what_i_know.append("- Python 專案")
        spec_dir = os.path.join(self.project_root, ".trellis", "spec")
        if os.path.exists(spec_dir):
            print(f"   ✅ 發現 spec 文件")
            what_i_know.append("- 專案有 .trellis/spec 架構文件")
        prd_content = f"\n## What I already know\n\n"
        prd_content += (
            "\n".join(what_i_know) if what_i_know else "\n- (無自動收集資訊)\n"
        )
        if self.prd_file:
            with open(self.prd_file, "a", encoding="utf-8") as f:
                f.write(prd_content)
            print(f"   ✅ PRD 更新完成")
        print()

    def step_two(self):
        """Step 2: Classify Complexity"""
        print(f"{BLUE}=== Step 2: Classify Complexity {RESET}")
        print()
        print("📊 **請對本次任務的複雜度進行分類：**")
        print()
        print(f"{BOLD}複雜度分類標準：{RESET}")
        print(
            f"  | 複雜度   | 標準                           | 處理方式                        |"
        )
        print(
            f"  |----------|--------------------------------|--------------------------------|"
        )
        print(
            f"  | Trivial  | 單行修復、typo、明顯的修改     | 跳過 brainstorm，直接實作       |"
        )
        print(
            f"  | Simple   | 目標清晰，1-2 檔案，範圍明確定 | 只問 1 個確認問題，進入 Step 5 |"
        )
        print(
            f"  | Moderate | 多個檔案，有一定模糊性         | 問 2-3 個高價值問題，完整流程   |"
        )
        print(
            f"  | Complex  | 目標模糊，架構選擇，多方案     | 完整 brainstorm 所有步驟        |"
        )
        print()
        options = [
            ("1", "trivial", "Trivial"),
            ("2", "simple", "Simple"),
            ("3", "moderate", "Moderate"),
            ("4", "complex", "Complex"),
        ]
        for opt_id, _, desc in options:
            print(f"  {opt_id}. {desc}")
        while True:
            choice = input(f"\n{BOLD}請輸入選項 (1-4): {RESET}").strip()
            matching = [o for o in options if o[0] == choice]
            if matching:
                _, complexity, _ = matching[0]
                self.complexity = complexity
                break
            else:
                print(f"{RED}無效選項，請輸入 1-4{RESET}")
        print(f"{GREEN}✅ 已設定複雜度：{self.complexity.upper()}{RESET}")
        print()

    def step_three(self):
        """Step 3: Question Gate"""
        print(f"{BLUE}=== Step 3: Question Gate {RESET}")
        print()
        print(f"{BOLD}🚪 問題守門機制{RESET}")
        print()
        print("在問任何問題之前，必須經過三道守門機制：")
        print(f"  {GREEN}Gate A{RESET} — 能否從代碼/配置/文件/研究推導？→ 不問，先調查")
        print(f"  {GREEN}Gate B{RESET} — 是否是元問題/懶惰問題？→ 不問，直接採取行動")
        print(
            f"  {GREEN}Gate C{RESET} — 是否是 Blocking 或 Preference 問題？→ 只問這兩類"
        )
        print()

    def step_four(self):
        """Step 4: Research-first Mode"""
        print(f"{BLUE}=== Step 4: Research-first Mode {RESET}")
        print()
        print(f"{BOLD}📚 研究優先模式{RESET}")
        print()
        print("對於技術選擇，先研究再問用戶。")
        print()
        is_research_mode = (
            input(f"{BOLD}是否進入研究優先模式？(y/n): {RESET}").strip().lower()
        )
        if is_research_mode not in ["y", "yes"]:
            print(f"{BLUE}跳過研究優先模式{RESET}")
            print()
            return

    def step_four_point_five(self):
        """Step 4.5: Masters' Collective Expansion (V2.0)"""
        print(f"{BLUE}=== Step 4.5: Masters' Collective Expansion {RESET}")
        print()
        if self.skip_roundtable:
            print(f"{YELLOW}⚠️ 跳過 Roundtable（無 Persona）{RESET}")
            print()
            return
        print(f"{BOLD}🎭 大師集思會：3D 視角擴展{RESET}")
        print()
        print("每位大師將從三個維度提供專業視角：")
        print(f"  1. {GREEN}演化的視角 (Future){RESET}")
        print(f"  2. {GREEN}關聯場景 (Related){RESET}")
        print(f"  3. {GREEN}失敗邊界 (Failure){RESET}")
        print()

    def step_five(self):
        """Step 5: Expansion Sweep (DIVERGE)"""
        print(f"{BLUE}=== Step 5: Expansion Sweep (DIVERGE) {RESET}")
        print()
        print(f"{BOLD}🌊 廣化思維階段{RESET}")
        print()
        print("在深入設計之前，讓我快速廣化思考三個類別：")
        print()
        print(f"{GREEN}1️⃣  未來演化 (Future Evolution){RESET}")
        print("   ├── 這個功能在 1-3 個月內可能演變成什麼？")
        print("   └── 現在值得保留哪些擴展點？")
        print()
        future_input = input("   輸入您的想法（可多行，空行完成）:\n   > ").strip()
        while not future_input:
            future_input = input("   > ").strip()
        print()
        print(f"{GREEN}2️⃣  關聯場景 (Related Scenarios){RESET}")
        print("   ├── 什麼是相鄰的命令/流程應該保持一致？")
        print("   └── 有什麼預期的一致性 (parity)？")
        print()
        related_input = input("   輸入您的想法（可多行，空行完成）:\n   > ").strip()
        while not related_input:
            related_input = input("   > ").strip()
        print()
        print(f"{GREEN}3️⃣  失敗邊界 (Failure & Edge Cases){RESET}")
        print("   ├── 衝突、離線/網路失敗、重試、冪等性")
        print("   ├── 輸入驗證、安全邊界")
        print("   └── 權限檢查、回滾")
        print()
        failure_input = input("   輸入您的想法（可多行，空行超過）:\n   > ").strip()
        while not failure_input:
            failure_input = input("   > ").strip()
        print()
        print(f"{YELLOW}📊 MVC 範圍決策{RESET}")
        print()
        print("1. 當前需求僅（最小可實行）")
        print("2. 加入擴展點")
        print("3. 加強穩固性/一致性")
        print("4. 其他")
        mvp_choice = input(f"{BOLD}請選擇 (1-4): {RESET}").strip()
        if mvp_choice == "1":
            mvp_description = "當前需求僅（最小可實行 MVP）"
        elif mvp_choice in ["2", "3"]:
            extra = input(f"\n{BOLD}請描述：{RESET} ").strip()
            mvp_description = f"當前需求 + {extra}"
        elif mvp_choice == "4":
            mvp_description = input(f"\n{BOLD}請描述您的需求：{RESET} ").strip()
        else:
            mvp_description = "當前需求僅（最小可實行 MVP）"
        print(f"{GREEN}✅ MVC 範圍：{mvp_description}{RESET}")
        print()
        print(f"{BLUE}📝 **寫入 Expansion Sweep 結果到 PRD...{RESET}")
        output = "\n## Expansion Sweep Results\n\n"
        output += "### 1. 未來演化 (Future Evolution)\n\n" + future_input + "\n\n"
        output += "### 2. 關聯場景 (Related Scenarios)\n\n" + related_input + "\n\n"
        output += "### 3. 失敗邊界 (Failure & Edge Cases)\n\n" + failure_input + "\n\n"
        output += "### MVP Scope Decision\n\n- " + mvp_description + "\n\n"
        if self.prd_file:
            with open(self.prd_file, "a", encoding="utf-8") as f:
                f.write(output)
            print(f"   ✅ 已寫入 Expansion Sweep 結果")
        print()

    def step_six(self):
        """Step 6: Q&A Loop (CONVERGE)"""
        print(f"{BLUE}=== Step 6: Q&A Loop (CONVERGE) {RESET}")
        print()
        print(f"{BOLD}🎯 收斂階段{RESET}")
        print()
        print("我將一次問一個問題，等待您的答案，並立即更新 PRD。")
        print()
        print("問題優先順序：")
        print("  1. MVP 範圍邊界 (包含/排除)")
        print("  2. 偏好決策 (在呈顯具體選項後)")
        print("  3. 失敗/邊緣行為 (僅推動 MVC 的關鍵路徑)")
        print("  4. 成功指標與接納標準")
        print()
        qa_log = []
        while True:
            user_question = input(
                f"{BOLD}您要問的問題是？(或 'done' 完成): {RESET}"
            ).strip()
            if not user_question or user_question.lower() in ["done", "skip"]:
                break
            print()
            print(f"📝 **記錄問題：'{user_question}'**")
            print()
            print("問題類型：1.MVP 範圍 2.偏好決策 3.失敗/邊緣 4.成功指標")
            q_type = input(f"{BOLD}請選擇類型 (1-4): {RESET}").strip()
            type_map = {
                "1": "MVP 範圍邊界",
                "2": "偏好決策",
                "3": "失敗/邊緣行為",
                "4": "成功指標",
            }
            question_type = type_map.get(q_type, "其他")
            print()
            is_multiple = input(
                f"{BOLD}是否為多選題？(y/n): {RESET}"
            ).strip().lower() in ["y", "yes"]
            options = []  # Initialize to avoid undefined variable
            if is_multiple:
                print(f"{YELLOW}請提供選項（每行一個，輸入 'done' 完成）：{RESET}")
                while True:
                    opt = input("   > ").strip()
                    if opt.lower() == "done":
                        break
                    if opt:
                        options.append(opt)
                for i, opt in enumerate(options, 1):
                    print(f"{i}. {opt}")
                print("0. 其他")
            print()
            print(f"{YELLOW}請提供答案：{RESET}")
            answer = input("> ").strip()
            while not answer:
                answer = input("> ").strip()
            print()
            qa_entry = {
                "question": user_question,
                "type": question_type,
                "is_multiple_choice": is_multiple,
                "options": options if is_multiple else None,
                "answer": answer,
                "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            }
            qa_log.append(qa_entry)
            update_prd = input(
                f"{BOLD}是否將此 Q&A 記錄到 PRD？(y/n): {RESET}"
            ).strip().lower() in ["y", "yes"]
            if update_prd and self.prd_file:
                with open(self.prd_file, "a", encoding="utf-8") as f:
                    f.write(f"\n### Q&A ({question_type})\n\n")
                    f.write(f"- **問題**: {user_question}\n")
                    f.write(f"- **類型**: {question_type}\n")
                    if is_multiple and options:
                        f.write(f"- **選項**:\n")
                        for opt in options:
                            f.write(f"  - {opt}\n")
                    f.write(f"- **答案**: {answer}\n")
                    f.write(f"- **時間**: {qa_entry['timestamp']}\n\n")
                print(f"   ✅ 已記錄到 PRD")
            print()
        print(f"{GREEN}✅ 共收集 {len(qa_log)} 個 Q&A{RESET}")
        print()

    def step_seven(self):
        """Step 7: Propose Approaches + ADR-lite"""
        print(f"{BLUE}=== Step 7: Propose Approaches + ADR-lite {RESET}")
        print()
        print(f"{BOLD}💡 提出方法與記錄決策{RESET}")
        print()
        print("請描述 2-3 個可行的方法：")
        num_ap = input(f"{BOLD}要描述多少種方法？(2-3): {RESET}").strip()
        try:
            num_ap = max(2, min(3, int(num_ap)))
        except ValueError:
            num_ap = 2
        approaches = []
        for i in range(num_ap):
            print(f"\n--- 方法 {i + 1} ---")
            ap_name = input(f"{BOLD}名稱：{RESET} ").strip()
            is_rec = input(f"{BOLD}是否推薦？(y/n): {RESET}").strip().lower() in [
                "y",
                "yes",
            ]
            ap_how = input(f"{BOLD}如何運作：{RESET} ").strip()
            ap_pros = input(f"{BOLD}優點：{RESET} ").strip()
            ap_cons = input(f"{BOLD}缺點：{RESET} ").strip()
            approaches.append(
                {
                    "name": ap_name,
                    "recommended": is_rec,
                    "how": ap_how,
                    "pros": ap_pros,
                    "cons": ap_cons,
                }
            )
        opts_str = (
            " / ".join([f"方法 {i + 1}" for i in range(len(approaches))]) + " / 其他"
        )
        print(f"\nWhich direction do you prefer: {opts_str}?")
        ch = input(f"{BOLD}請選擇：{RESET} ").strip()
        chosen = (
            approaches[int(ch) - 1]["name"]
            if ch.isdigit() and 1 <= int(ch) <= len(approaches)
            else input(f"{BOLD}請描述：{RESET} ").strip()
        )
        print(f"{YELLOW}📝 記錄 ADR-lite{RESET}")
        ctx = input(f"{BOLD}Context (為什麼需要決策): {RESET} ").strip()
        dec = input(f"{BOLD}Decision (選擇的方法): {RESET} ").strip()
        cons = input(f"{BOLD}Consequences (權衡/風險): {RESET} ").strip()
        out = f"\n## Decision (ADR-lite)\n\n**Context**: {ctx}\n\n**Decision**: {dec}\n\n**Consequences**: {cons}\n\n"
        if self.prd_file:
            with open(self.prd_file, "a", encoding="utf-8") as f:
                f.write(out)
            print(f"   ✅ 已寫入 ADR-lite")
        print()

    def step_eight(self):
        """Step 8: Final Confirmation"""
        print(f"{BLUE}=== Step 8: Final Confirmation {RESET}")
        print()
        print(f"{BOLD}✅ 最終確認{RESET}")
        print("這裡是完整需求的理解摘要：")
        gr = input(f"{BOLD}Goal (一句話): {RESET} ").strip()
        print("Requirements (每行一個，'done' 完成):")
        reqs = []
        while True:
            r = input("   - ").strip()
            if r.lower() == "done":
                break
            if r:
                reqs.append(r)
        print("Acceptance Criteria (每行一個，'done' 完成):")
        acs = []
        while True:
            a = input("   - [ ] ").strip()
            if a.lower() == "done":
                break
            if a:
                acs.append(a)
        oos = input(f"{BOLD}Out of Scope: {RESET} ").strip()
        ta = input(f"{BOLD}Technical Approach: {RESET} ").strip()
        print("Implementation Plan (每行一個 PR, 'done' 完成):")
        impls = []
        while True:
            p = input("   PR: ").strip()
            if p.lower() == "done":
                break
            if p:
                impls.append(p)
        co = f"\n## Final Confirmation\n\n**Goal**: {gr}\n\n**Requirements**:\n\n"
        for r in reqs:
            co += f"- {r}\n"
        co += "\n**Acceptance Criteria**:\n\n"
        for a in acs:
            co += f"- [ ] {a}\n"
        co += "\n**Definition of Done**:\n- Tests added/updated\n- Lint/typecheck/CI green\n- Docs updated\n- Rollout/rollback considered\n\n**Out of Scope**:\n\n- {oos}\n\n**Technical Approach**:\n\n{ta}\n\n**Implementation Plan**:\n\n"
        for i, im in enumerate(impls, 1):
            co += f"- PR{i}: {im}\n"
        co += "\n"
        if self.prd_file:
            with open(self.prd_file, "a", encoding="utf-8") as f:
                f.write(co)
            print(f"   ✅ 已寫入最終確認到 PRD")
        print(f"\n{GREEN}🎉 Brainstorm 完成！{RESET}")
        print(f"📄 PRD 文件位置：{self.prd_file}")
        print("\n接下來可以開始實作：")
        print("  1. 閱讀 PRD 確認需求")
        print("  2. 執行 /trellis:start 啟動實作流程")
        print()
