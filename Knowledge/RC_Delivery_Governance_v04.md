# RC–Accenture · Delivery Governance Log

**Version:** 0.4 – completed for Gianmarco Meroni, 3 Nov 2026 (builds on v0.3 of 30 Oct)
**Owner:** Jacopo Beltramo
**Date:** November 2026

---

> **How to read this version**
> Every answer carries its source in brackets. The codes are listed at the end.
> **⚑ NOT ON RECORD** means no contract, proposal, cockpit or SteerCo material answers the question. Each one is an open action.
> **✎ CORRECTED** means v0.2 carried a figure or fact that the record contradicts.
> **Δ v0.4** means the fact changed or surfaced after v0.3 (30 Oct). The sources are the signed DocuSign PDFs filed 2–3 Nov, contracts commits of 30 Oct–3 Nov, and the live cockpit at rev 647 (2 Nov).
> RAG uses the SteerCo legend: ON TRACK · AT RISK · OFF TRACK · ON HOLD · SHIPPED. Statuses come from the official deck of 30 Oct [OCT].
> **"Consumed to date": no actual burn is recorded in any system we hold.** The live cockpit (Neon, schema v12) holds plans only. It has no timesheet or actuals table. Real consumption sits in Accenture time reporting. The figures below are **invoiced per the WO schedule**, which is not burn.

---

## Read this first: what changed

### Corrections to v0.2 (carried from v0.3)

1. **The Foundry contract does not expire in December 2026.** MSOW 2712 **CO01 was signed on 27 Oct 2026**, and the term now runs to **31 Dec 2028** [SIG CO01].
2. **VitalBI is signed: WO14**, €40,000, 16 Nov–31 Dec 2026. It is funded by **EOS Growth**, not EOS Core [SIG WO14].
3. **OMS NA is WO13**, €75,000, 2 Nov–31 Dec 2026. Ariba/SAP still records it as WO 14 [REG].
4. **One Stream WO09 is €110,000, not €98,252.** The €98,252 was an old engine-computed WO09 value in a cockpit session. No document carries it [SIG WO09; T:CKP].
5. **"Phase 0 at no charge" and "Sprint 1 on written confirmation" are NSV terms, not One Stream terms** [Q:nsv].
6. **RC Roles Q1.27 (€189K, three roles) is superseded.** Under the FY27 split, the Programme Director stands alone. The Change Manager and the Sustainability SME move into OpBI & Sustainability [FY27; REG].
7. **Masterdata DDL is archived.** Its reserved WO13 went to OMS NA [REG].
8. **Funding bodies:**
   - Aurora is EOS Growth.
   - CEE Portfolio is EOS Core.
   - The Sustainability lines are split across bodies (see that workstream) [WO06; WO07; WO08; WO15].

### New since v0.3 (Δ v0.4)

- **Signed copies are now filed** (DocuSign, untracked in the contracts repo). Accenture signed through Sandie Virlouvet (MD); Brian Connolly signed CO01.

  | Document | Signed | Mars signatory                          |
  | -------- | ------ | --------------------------------------- |
  | WO08     | 20 Oct | Matthew Hillegass (Commercial Director) |
  | WO09     | 27 Oct | Pedro Marques (Strategic Sourcing)      |
  | WO11     | 27 Oct | Matthew Hillegass                       |
  | WO12     | 27 Oct | Pedro Marques                           |
  | CO01     | 27 Oct | Matthew Hillegass                       |
  | WO14     | 28 Oct | Matthew Hillegass                       |

  [SIG]

- **⚑ No signed copy is on file for WO13 (OMS NA) or WO15 (SUDP).** The Oct deck says "All WOs are signed" [OCT s7], but only the PDFs above prove it. The register's status column is still empty [REG].
- **⚑ The signed WO09 says Start/Effective 19 Oct 2026.** The repo copy and the register say 2 Nov. Use the signed date [SIG WO09].
- **The FY27 WO numbers are now fixed in the contracts register.** v0.3 used the deck's older numbering [REG; LIVE]:

  | WO   | FY27 line                              | €                                                             | Status                    |
  | ---- | -------------------------------------- | ------------------------------------------------------------- | ------------------------- |
  | WO19 | EOS Value Dashboard H1                 | €170K in the doc, €160K in the register ⚑                     | drafting                  |
  | WO20 | Gateway Q1                             | €95K                                                          | drafting, no document yet |
  | WO21 | Sphynx (One Enablement)                | €440K                                                         | drafted                   |
  | WO22 | OpBI & Sustainability H1               | €594K, or **€574K payable** after a €20K 2026 carry-forward ⚑ | drafting, unmerged branch |
  | WO23 | Programme Director (RC Embedded Roles) | €270K                                                         | reserved                  |
  | WO24 | SRM NA Senior PM + BA H1               | €213.5K                                                       | reserved                  |
  | WO25 | Aurora R6                              | €85K                                                          | reserved                  |
  | WO26 | Classification Engine                  | €141K, if awarded                                             | reserved                  |

- **Q4.26 WOs added:** WO16 SWEEP backend (€20K, December, owner Vinicius) and WO18 Demand LTO pilot (€53.5K, from 23 Nov, owner Pragun). Both are new lines not in v0.2 [REG].
- **The cockpit (rev 647) has archived** NSV, Transformational DDL, CORTEX Phase 1, Masterdata DDL and both D&A EDM Support lines [LIVE]. Confirm that each archive is a decision, not a clean-up.
- **Dates that passed on 2 Nov, outcomes ⚑ NOT ON RECORD:**
  - WO09 and WO13 started.
  - CS Trusted model second review.
  - OMP/Solventure feasibility session (Gateway).
- **Classification Engine proposal is due 6 Nov, in three days.**

---

## FUNDING BODY: EOS CORE

> ✎ Aurora sits under EOS Growth [WO06; WO08]. It is kept here for the template order.

---

### Aurora R5 – EOS Delivery

| Field                 | Answer                                                                                                                                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RC client owner       | Pierre Mc Gregor, Mars SOW Owner of WO06 and WO08 [WO08]                                                                                                                                                   |
| RC escalation contact | ⚑ NOT ON RECORD. The L2 route used for the CS Module on 30 Sep is the precedent [OCT]                                                                                                                      |
| WO reference          | ✎ **WO06 (Q3) + WO08 (Q4)**, the "Aurora Deployment" service in WO08 §3.1, EOS Growth. FY27: **WO25 Aurora R6**, €85K, Feb–Jun 2027, reserved [WO08; REG]                                                  |
| Total budget envelope | **€80K for 2026**: WO06 R5 Scaling €60K + WO08 Deploy €20K. Clinical Alliance (€30K) was descoped and credited to WO07 [LIVE; Q:aurora]                                                                    |
| Consumed to date      | ⚑ No actuals. WO06 is fully invoiced. WO08 has invoiced the October instalment, €127,156.81 of €418,000 [WO08]                                                                                             |
| Remaining             | WO08 has €290,843.19 left to invoice: Nov €121,760.44 + Dec €169,082.75 [WO08]. ⚑ The cockpit still plans all Aurora Deploy effort in Q3 and nothing in Q4 [LIVE]. Re-plan it                              |
| Give-back mechanism?  | **The quotation says yes** ("only consumed capacity is invoiced"). **WO08 has no give-back clause.** In practice, give-back runs as a credit on the next WO: WO07 carried −€30K from WO06 [Q:aurora; WO07] |
| Current status (RAG)  | **ON HOLD** [OCT s11]                                                                                                                                                                                      |
| Why (one line)        | The build is complete and the data is validated internally. UAT is paused until the window agreed with Aurora project management [OCT s11]                                                                 |
| Next milestone + date | UAT **2–27 Nov**, with UF support 9–20 Nov. **Go-live 23 Nov**, then 4 weeks of Hypercare to about 21 Dec [OCT s11]                                                                                        |
| Open risk or blocker  | **Go-live (23 Nov) falls before UAT closes (27 Nov).** The plan contradicts itself. Hypercare also runs into the year-end freeze                                                                           |

---

### NSV EU Completion

| Field                                   | Answer                                                                                                                                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| RC client owner                         | ⚑ Not formally named. The scoping brief says Vinicius Zgoda Parizotto is "the RC NSV PM (for now)" and the primary RC counterpart. Victoria Etienne is the Finance SME [Q:nsv brief]       |
| RC escalation contact                   | ⚑ NOT ON RECORD. Pierre Mc Gregor was cc'd on the 17 Sep RFQ [Q:nsv brief]                                                                                                                 |
| WO reference                            | Unsigned. Dropped from the 2026 portfolio on 27 Oct; "under discussion" on FY27. **Δ Archived in the cockpit** [PORT; FY27; LIVE]                                                          |
| Total budget envelope                   | €110,000 = Q4.26 €46,800 + Q1.27 €63,200, 259 BD [Q:nsv]                                                                                                                                   |
| Consumed to date                        | €0. There is no WO                                                                                                                                                                         |
| Remaining                               | n/a                                                                                                                                                                                        |
| No give-back clause confirmed?          | **Yes, there is no give-back.** Capacity reserved for a sprint is consumed whether or not the RC dependency arrives [Q:nsv; PROP]                                                          |
| Phase 0 dependency validation complete? | ⚑ NOT ON RECORD. It was planned for October at no charge [Q:nsv]                                                                                                                           |
| Dependencies unresolved?                | ⚑ Status NOT ON RECORD. The brief lists them in §3.4. Two are on the critical path: (1) Poland data must be in UAT before go-live; (2) the Sales Detail defect sits with IBM [Q:nsv brief] |
| Current status (RAG)                    | No RAG. Not contracted, and archived in the cockpit                                                                                                                                        |
| Why (one line)                          | The quotation is out, but no WO is raised and NSV is not on the December signing calendar                                                                                                  |
| Next milestone + date                   | Sprint 1 start: **no date possible.** The quoted plan (10 sprints, 2 Nov–31 Mar) has already slipped. ⚑ RC decision needed: revive or close                                                |
| Open risk or blocker                    | Every week of delay compresses a fixed plan with no give-back. It is a takeover of Columbus's failed sprints, so RC will compare it with Columbus                                          |

---

### VitalBI Re-piping ✎ signed WO14, EOS Growth

| Field                                             | Answer                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RC client owner                                   | **Ash Panda**, Mars SOW Owner [SIG WO14]                                                                                                                                                                                                                                                                                                                                                                               |
| RC escalation contact                             | ⚑ NOT ON RECORD. Matthew Hillegass signed for Mars [SIG WO14]                                                                                                                                                                                                                                                                                                                                                          |
| WO reference                                      | **WO14**, vendor ref 0012688780, **signed 28 Oct** [SIG WO14]                                                                                                                                                                                                                                                                                                                                                          |
| Total budget envelope                             | €40,000, 83 MD, one December invoice [WO14]                                                                                                                                                                                                                                                                                                                                                                            |
| Consumed to date                                  | €0. The term starts 16 Nov                                                                                                                                                                                                                                                                                                                                                                                             |
| Remaining                                         | €40,000. About 64 MD are consumed in 2026; about 19 MD carry into Q1.27 under the carry-forward clause for reconciliation, release and Hypercare [REG]                                                                                                                                                                                                                                                                 |
| Architects' session with Vital BI team scheduled? | ⚑ **Not scheduled on record.** WO14 makes it an RC dependency "within November". The RC information pack was due 23 Oct, and receipt is not on record [WO14; Q:vitalbi]                                                                                                                                                                                                                                                |
| Discovery gate confirmed for November?            | The term puts Discovery from 16 Nov; any re-issue at the gate goes through the Change Order Process (§6) [WO14]. ⚑ RC confirmation of the gate date NOT ON RECORD                                                                                                                                                                                                                                                      |
| Current status (RAG)                              | No RAG. Signed, not started                                                                                                                                                                                                                                                                                                                                                                                            |
| Why (one line)                                    | The contract is in place, and delivery opens with Discovery on 16 Nov                                                                                                                                                                                                                                                                                                                                                  |
| Next milestone + date                             | Discovery **16 Nov 2026**. Build in December. Release and Hypercare in **Q1 2027 from carried capacity** [WO14]                                                                                                                                                                                                                                                                                                        |
| Open risk or blocker                              | (1) Whether Vital BI can consume the format natively is untested; that sits with IBM. (2) Procurement may read the €40K December invoice for 2027 work as prepayment. (3) A shipped-volume build would need a Change Order. (4) **Δ The cockpit plans Dec–Feb, outside the WO14 term**; re-plan it [LIVE]. (5) The quotation V1.3 still says give-back with a €9.7K / €30.3K split, which contradicts WO14 [Q:vitalbi] |

---

### Transformational DDL

| Field                       | Answer                                                                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| RC client owner             | **Pierre** (October action owner; it was Ash in September) [OCT s7]                                                                             |
| RC escalation contact       | ⚑ NOT ON RECORD                                                                                                                                 |
| WO reference                | Unsigned. No scope and no quotation. **Δ Archived in the cockpit** [LIVE]                                                                       |
| Budget envelope submitted   | €15,000, EOS Core, Oct–Dec 2026 [PL29]                                                                                                          |
| Correct computed cost       | ✎ **€22,852 is internal cost, not a price**: 1 FA × 3 months at €394/day. No client price was ever set [PL29; LIVE]                             |
| Envelope corrected with RC? | **No.** Do not present it                                                                                                                       |
| Current status (RAG)        | No RAG. "Accenture looking for candidates" [OCT s7]. The cockpit has since archived it [LIVE]                                                   |
| Next milestone + date       | ⚑ NOT ON RECORD. A candidate must be named before a WO can be priced                                                                            |
| Open risk or blocker        | The envelope mismatch, plus a 3-month Oct–Dec window that is now at most 2 months. ⚑ Confirm with Pierre whether it is dead or deferred to 2027 |

---

### Classification Engine ✎ now a competitive bid

| Field                 | Answer                                                                                                                                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RC client owner       | RC D&A, which issued the brief "Customer Classification – Retail Coverage Model". ⚑ Named owner NOT ON RECORD [PROP]                                                                                                                                 |
| RC escalation contact | ⚑ NOT ON RECORD                                                                                                                                                                                                                                      |
| WO reference          | Unsigned. **WO26 reserved**; signs in November if awarded [REG]                                                                                                                                                                                      |
| Total budget envelope | ✎ **€141,500 fixed**, 318.5 BD, **Dec 2026–May 2027**. The register and cockpit round it to €141K. The €130K give-back quotation is superseded [Q:class; REG; LIVE]                                                                                  |
| Scope documented?     | **Yes.** The proposal covers the ABCD grade, P4H, a dashboard and the Salesforce write-back, sized for up to 8 markets, 15,000 accounts and 150 users [Q:class]                                                                                      |
| Current status (RAG)  | No RAG. Bid in preparation; clarification and vendor-question files drafted [PROP]                                                                                                                                                                   |
| Next milestone + date | **Proposal submission 6 Nov 2026.** G0 set-up gate on 4 Dec if awarded [Q:class]                                                                                                                                                                     |
| Open risk or blocker  | (1) It is competitive, so it can be lost. (2) Is Google (P4H) integration in scope? Still open. (3) The proposal claims "95% right first time at the DARB and RFC boards", while the September deck says 89%. **Fix before 6 Nov** [Q:class; SEP s5] |

---

### CORTEX Phase 1

| Field                  | Answer                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RC client owner        | ⚑ NOT ON RECORD. The cortex brief requires a named PO/PM, and naming sits with Mark Sumner [CTX]                                                                                                                                                                                                                                                                                                        |
| RC escalation contact  | ⚑ NOT ON RECORD                                                                                                                                                                                                                                                                                                                                                                                         |
| WO reference           | Unsigned, Q1.27, "under discussion" [FY27]. **Δ Archived in the cockpit** [LIVE]                                                                                                                                                                                                                                                                                                                        |
| Total budget envelope  | €60,000, EOS Core, Jan–Mar 2027 [LIVE]                                                                                                                                                                                                                                                                                                                                                                  |
| Scope document exists? | **No quotation or scope document.** **Δ A directional scope exists** in the cortex programme brief (23 Jun) [CTX]: (1) a new build on RC Lake standards, 1Nav primary, DNA ingestion; (2) an independent assessment of the Columbus build before any code; (3) Octopus path validation and Prime Insights / Sievo alignment; (4) GPO engagement (S2P, L2C, R2R); (5) CORETO 2.0 live before OMP go-live |
| Phase 1 of what?       | **CORETO (commercial control tower) rebuild**: Phase 1 is assessment, discovery and design [CTX]. The team shape confirms it: FA, Architect and DL, no engineer [LIVE]                                                                                                                                                                                                                                  |
| Current status (RAG)   | No RAG. Envelope only, archived in the cockpit                                                                                                                                                                                                                                                                                                                                                          |
| Next milestone + date  | ⚑ NOT ON RECORD                                                                                                                                                                                                                                                                                                                                                                                         |
| Open risk or blocker   | (1) No scope. (2) **The "$511K previously invested" figure has no source** in any repo or session. The brief says only that "the spend so far went into a build that is architecturally non-compliant". **Source it or drop it** before it reaches a client page [CTX]                                                                                                                                  |

---

## FUNDING BODY: EOS GROWTH

---

### One Stream Enablement (Sphynx)

| Field                                   | Answer                                                                                                                                                                                                                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| RC client owner                         | **Vinicius Zgoda Parizotto**, Mars SOW Owner of WO09 and WO21 [SIG WO09; WO21]                                                                                                                                                                                                       |
| RC escalation contact                   | ⚑ NOT ON RECORD. Pedro Marques (Strategic Sourcing) signed WO09 [SIG WO09]                                                                                                                                                                                                           |
| WO reference                            | **WO09**, vendor ref 0012659426, **signed 27 Oct**. FY27: **WO21 Sphynx**, drafted [SIG WO09; WO21]                                                                                                                                                                                  |
| Total budget envelope                   | ✎ **WO09: €110,000**, 167 BD (not €98,252). ✎ **FY27: WO21 €440,000**, 545 MD, 1 Feb–31 Dec 2027, 11 monthly invoices. Funding is **D&A**, not Petcare/EOS. It replaces the €220K Q1.27 pipeline line [WO21; LIVE]                                                                   |
| Consumed to date                        | €0 invoiced. The first invoice is in November [WO09]                                                                                                                                                                                                                                 |
| Remaining                               | €110,000: €55,000 Nov + €55,000 Dec [WO09]                                                                                                                                                                                                                                           |
| Phase 0 dependency validation started?  | ✎ Not a One Stream term; that is NSV. Pre-term work: the data dictionary first draft [OCT s12]                                                                                                                                                                                       |
| HFM decommission target                 | **January 2027**, 300+ Finance users. A Validation Report must confirm HFM parity [SIG WO09]. WO21 excludes HFM and its decommissioning [WO21]                                                                                                                                       |
| Sphinx adjacency – any impact on scope? | **None. Sphynx is this stream**, renamed "Sphynx · One Enablement" [OCT content.py]. WO21 starts from a WO09 close-out statement [WO21]                                                                                                                                              |
| Current status (RAG)                    | **ON TRACK** [OCT s12]                                                                                                                                                                                                                                                               |
| Why (one line)                          | The data dictionary is in draft, and feedback on the inventory document is pending [OCT s12]                                                                                                                                                                                         |
| Next milestone + date                   | WO09 delivery from 2 Nov (Δ the signed WO says 19 Oct). WO21 signs in December for a 1 Feb start [SIG WO09; WO21]                                                                                                                                                                    |
| Open risk or blocker                    | (1) Two months to HFM parity, with no give-back. (2) **Gap from 1 Jan to 1 Feb 2027** between WO09 and WO21. (3) The solution statement says "1NAV and S/4", but every scope line says 1NAV only. (4) WO09 also cites vendor ref 0012566957 (Gateway's); confirm which applies [REG] |

---

### Masterdata DDL ✎ archived

| Field                  | Answer                                                                    |
| ---------------------- | ------------------------------------------------------------------------- |
| RC client owner        | Ash (September action). Merged into the single DDL action on 26 Oct [OCT] |
| RC escalation contact  | n/a                                                                       |
| WO reference           | **Archived; it will not be drafted.** Its WO13 went to OMS NA [REG; LIVE] |
| Total budget envelope  | €42,000, now void. It was underpriced: €42,560 internal cost [PL29]       |
| Scope document exists? | No                                                                        |
| Resource identified?   | No. Interviews were running in September (Ash · Alexis) [SEP recap]       |
| Current status (RAG)   | ARCHIVED                                                                  |
| Next milestone + date  | None                                                                      |
| Open risk or blocker   | None. **Remove it from the log**                                          |

---

### RC Roles Q1.27 ✎ superseded

| Field                                 | Answer                                                                                                                                                                                                                                                                                                     |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RC client owner                       | **Ash Panda**, FY27 owner of RC Embedded Roles [FY27]. Pierre is SOW Owner of WO08, which carries Q4.26 [WO08]                                                                                                                                                                                             |
| RC escalation contact                 | ⚑ NOT ON RECORD                                                                                                                                                                                                                                                                                            |
| WO reference                          | ✎ **WO23** (reserved, December), Programme Director (RC Embedded Roles) [REG]                                                                                                                                                                                                                              |
| Total budget envelope                 | ✎ **€270K for FY27**, 257 MD, Jan–Dec 2027, Programme Director only. It replaces €189K for one quarter and three roles [REG; LIVE]                                                                                                                                                                         |
| Covers                                | ✎ **Jacopo only.** Lodovica (Change Manager) and Davide (Sustainability SME) move into **WO22 OpBI & Sustainability**, owner Johnny Hansom: "Change Management for Analytics 4 EOS" and "Sustainability Design Authority" [WO22]                                                                           |
| Renewal conversation started with RC? | Partly. OpBI & Sustainability is **confirmed with RC**. RC Embedded Roles is **not** [FY27]                                                                                                                                                                                                                |
| Target to sign before                 | December 2026: WO22 and WO23 [REG]                                                                                                                                                                                                                                                                         |
| Current status (RAG)                  | No RAG (pipeline)                                                                                                                                                                                                                                                                                          |
| Open risk or blocker                  | (1) The Programme Director line is not confirmed, and it sits beside the "PD rate −€60K" saving on the value slide. (2) Q4.26 RC Roles (€189K on WO08) is EOS Core in the cockpit but EOS Growth in WO08; fix the cockpit [LIVE; WO08]. (3) The cockpit description still says three roles at €189K [LIVE] |

---

### Gateway – Data Viz Extension Q1.27

| Field                  | Answer                                                                                                                                                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| RC client owner        | **Ash Panda**, Mars SOW Owner of WO05 [WO05]                                                                                                                                                                                         |
| RC escalation contact  | ⚑ NOT ON RECORD. The Supply scope decision went to L2 (Ash · Alexis) in September [SEP s12]                                                                                                                                          |
| WO reference           | ✎ **WO20** Gateway Q1 2027, "fixed scope, closes the WO05 residual", signs in December. Q2–Q4 follows as WO27 (March) [REG]                                                                                                          |
| Total budget envelope  | ✎ **€95,000**, 144 MD, Jan–Mar 2027, EOS Growth (not €75K). Q2–Q4 €450K, with no record behind it [REG; LIVE; FY27]                                                                                                                  |
| Scope document exists? | **No.** No quotation, and no WO20 document yet; its branch is empty [REG]                                                                                                                                                            |
| Resource plan          | Cockpit Jan–Mar: FA 1.7, Data Viz 4.5, DE 1.0 FTE-months (7.2 in total) [LIVE]                                                                                                                                                       |
| Current status (RAG)   | The extension has no RAG. Current WO05 delivery is **AT RISK** on Demand and Supply [OCT s11]                                                                                                                                        |
| Next milestone + date  | WO05 ends **30 Nov**. The OMP/Solventure session was on 2 Nov; outcome ⚑ NOT ON RECORD. WO20 scope is needed by **mid-Nov** to sign in December [OCT s11; REG]                                                                       |
| Open risk or blocker   | (1) No scope before the client sees it. (2) WO20 must close a WO05 residual that is still open: Supply actuals are missing in OMP, PSI & DDS sign-off was missed on 23 Oct, and Demand SIT is blocked by dev/pre-prod data [OCT s11] |

---

## FUNDING BODY: D&A

---

### D&A EDM Support

| Field                 | Answer                                                                                                                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RC client owner       | Pierre Mc Gregor, SOW Owner of WO08 [WO08]                                                                                                                                        |
| RC escalation contact | ⚑ NOT ON RECORD                                                                                                                                                                   |
| WO reference          | FY26: billed against WO08 in the cockpit but **not named in WO08 §3.1, by decision**. FY27: unsigned. **Δ Both lines are archived in the cockpit** [REG; LIVE]                    |
| Total budget envelope | FY26 **€9,000** / 17 MD. FY27 **€100,000**, DE 0.5→1.0 FTE (9.0 FTE-months) [LIVE]                                                                                                |
| Consumed to date      | ⚑ No actuals                                                                                                                                                                      |
| Remaining             | ⚑ FY26 is no longer on WO08 in the cockpit. Confirm whether it was dropped or moved                                                                                               |
| Current status (RAG)  | No RAG. Archived; it is not a stream                                                                                                                                              |
| Why (one line)        | It is a run line, not a project, and it now appears in neither the cockpit nor the FY27 calendar                                                                                  |
| Next milestone + date | ⚑ NOT ON RECORD                                                                                                                                                                   |
| Open risk or blocker  | It may overlap the open "BDS/Support funding" action (Alexis · Pierre) [OCT s7]. ⚑ Confirm with Pierre that it is closed, so that it does not come back as an unplanned signature |

---

### CEE Portfolio Rebuild ✎ EOS Core

| Field                 | Answer                                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- |
| RC client owner       | Pierre Mc Gregor, SOW Owner of WO07. Product Owner: Filip Rieder (CEE FP&A) [WO07; Q:cee]                             |
| RC escalation contact | ⚑ NOT ON RECORD                                                                                                       |
| WO reference          | WO07, vendor ref 0012627435, 10 Aug–30 Sep 2026 [WO07]                                                                |
| Total budget envelope | **€65K** cockpit estimate. WO07 is €120K in total (EOS Core €80.6K) and does not split by service [LIVE; WO07]        |
| Consumed to date      | WO07 is fully invoiced: €120,000 (Aug €50,526.32 + Sep €69,473.68) [WO07]                                             |
| Remaining             | €0. The term has ended                                                                                                |
| Current status (RAG)  | **SHIPPED** [OCT s12]                                                                                                 |
| Why (one line)        | Rebuilt to RC D&A standards on governed EU capacity. It replaces a report that took 2.5 minutes to load [Q:cee; PORT] |
| Next milestone + date | None; closed. NPS/CSAT surveys are planned [OCT s9]                                                                   |
| Open risk or blocker  | The BDS handover took about 5 weeks because IBM is at capacity. A structured route into IBM is needed [OCT s10]       |

---

### OMS NA ✎ WO13

| Field                 | Answer                                                                                                                                                                                                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RC client owner       | **Pragun Khera**, Mars SOW Owner. Commercial contact: Dagmara Sadzisz [WO13]                                                                                                                                                                                                     |
| RC escalation contact | ⚑ NOT ON RECORD                                                                                                                                                                                                                                                                  |
| WO reference          | **WO13**, vendor ref 0012681567, 2 Nov–31 Dec 2026. Ariba/SAP still shows WO 14. ⚑ **No signed copy on file** [REG]                                                                                                                                                              |
| Total budget envelope | €75,000, 125 MD, D&A. Invoiced €37,500 Nov + €37,500 Dec [WO13]                                                                                                                                                                                                                  |
| Scope                 | US market. Salesforce OMS orders and claims go into a new Trusted layer, and the Service Performance Model (Navision-only today) is extended with the US KPI set. Canada follows by configuration [WO13]                                                                         |
| Resource identified?  | Shape only, 3.3 FTE: Senior DE, FA & DL, part-time Architect, DE, Power BI Dev. ⚑ Named people NOT ON RECORD [WO13; LIVE]                                                                                                                                                        |
| Current status (RAG)  | No RAG. Started 2 Nov                                                                                                                                                                                                                                                            |
| Next milestone + date | Design, build, validation and Hypercare all by **31 Dec 2026** [WO13]                                                                                                                                                                                                            |
| Open risk or blocker  | (1) **A four-month plan is compressed into two**, on top of the year-end freeze. §6 commits Hypercare past 31 Dec at no extra fee. (2) **Pragun is on holiday 18 Nov–3 Dec**, during design sign-off; name a deputy. (3) Δ The cockpit plans Nov–Feb, outside the WO term [LIVE] |

---

### Sustainability Data Advisory

| Field                                                 | Answer                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RC client owner                                       | **Johnny Hansom**: steering on WO15, SOW Owner of WO11 OpBI and WO22 [WO11; WO22]. **Δ Andrew Brooks is now Mars SOW Owner of WO15** [WO15]                                                                                                                                                                                                                                                                                      |
| RC escalation contact                                 | ⚑ NOT ON RECORD. Andrew Brooks is the senior counterpart. Greg Rice runs the programme and commercial process [WO15; T:SUDP]                                                                                                                                                                                                                                                                                                     |
| WO reference                                          | ✎ **WO06 and WO08** (SME role inside RC Roles, EOS Growth), not WO07: WO07 has no sustainability service. **WO15** DCSM Sustainability Compliance (formerly SUDP). **WO16** SWEEP backend. FY27: **WO22** [WO06–WO08; WO15; WO16; WO22]                                                                                                                                                                                          |
| Total budget envelope                                 | SME: inside RC Roles, €189K a quarter, not split. **WO15: $90,000 USD**, 88 MD. **WO16: €20,000**, 20 MD [WO15; WO16]                                                                                                                                                                                                                                                                                                            |
| Consumed to date                                      | WO15 $0 and WO16 €0 (both run in December). SME: ⚑ not split                                                                                                                                                                                                                                                                                                                                                                     |
| Remaining                                             | WO15: $90,000, one December invoice. WO16: €20,000 [WO15; WO16]                                                                                                                                                                                                                                                                                                                                                                  |
| 2027 SUDP budget revision – invoicing decision taken? | Taken for 2026 only: one $90K December invoice [WO15]. ⚑ The 2027 revision is NOT ON RECORD. FY27 sustainability design sits in WO22 (Sustainability Design Authority, design only) [WO22]                                                                                                                                                                                                                                       |
| Current status (RAG)                                  | SME **ON TRACK** (27 Oct draft). The official 30 Oct deck has no Sustainability row [PORT]                                                                                                                                                                                                                                                                                                                                       |
| Why (one line)                                        | Strong contribution at the London workshop, and the data landscape is aligned with programme leadership [PORT]                                                                                                                                                                                                                                                                                                                   |
| Next milestone + date                                 | WO15: M1 fit-gap draft **week of 16 Nov**, M2 **week of 7 Dec**, M3 logical data model **31 Dec** [WO15]                                                                                                                                                                                                                                                                                                                         |
| Open risk or blocker                                  | (1) **Δ The WO15 draft (uncommitted) moved the term to 1–31 Dec and the funding to EOS Core.** M1 (16 Nov) now falls before the term starts. ⚑ Reconcile it. (2) No signed WO15 copy on file. (3) Andrew's condition: Amr Amin reviews the month-2 deliverables. (4) Platform ownership is disputed between two programme teams. (5) The Digital Core backfill for Davide's EOS role is a separate commercial [WO15; REG; T:CFF] |

---

## CROSS-WORKSTREAM

---

### Foundry Contract Renewal ✎ CO01 signed

| Field                         | Answer                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Current contract expiry       | ✎ **31 Dec 2028.** MSOW 2712 **CO01 was signed on 27 Oct 2026**: Brian Connolly for Accenture International Limited, Matthew Hillegass for Mars Information Services. Without it, the term ended 31 Dec 2026 [SIG CO01; MSOW §6]                                                                                                                                   |
| RC decision-maker for renewal | **Pierre Mc Gregor** (Mars SOW Owner on CO01). Buyer: Gavin Sullivan. Signatory: Matthew Hillegass (Commercial Director) [SIG CO01]                                                                                                                                                                                                                                |
| Renewal conversation started? | **Done. Signed** [SIG CO01; OCT s7]                                                                                                                                                                                                                                                                                                                                |
| Value case ready?             | Yes, in two versions on different bases; never put both on one page: **€534K / 18.2%** saving vs market [SEP s5], and **€580K / 29%** of €2.0M EOS spend for CIO/CFO [CIO]                                                                                                                                                                                         |
| Risks if not renewed by       | n/a, renewed. CO01 terms: a 2027–2028 baseline of 210 BD per quarter, estimated fees €482,500 a year, and a rate card of $450/MD (Flex) and $960/MD (CM, Architect, SME) [SIG CO01]                                                                                                                                                                                |
| Open risk or blocker          | (1) **The December signing wave** is now the risk: WO19–WO25, about €1.86M, 54% of FY27's €3.45M. WO07 took 64 days to sign [FY27; SEP s10]. (2) Δ CO01 mixes a USD header with € fees against a $450 rate card: €482,500 a year is about €574/day. Check with Commercial [SIG CO01]. (3) The register still lists CO01 as "draft v0.1, unsigned"; update it [REG] |

---

## Open questions for Gianmarco: answers

**Budget**

1. **Consumed vs remaining per active WO.** **No burn exists in any system we hold.** The figures below are invoicing per the WO schedule as of 3 Nov. ⚑ Jacopo or Finance should pull actual hours from Accenture time reporting.

   | WO   | Value    | Invoiced to date | Still to invoice | Signed copy on file |
   | ---- | -------- | ---------------- | ---------------- | ------------------- |
   | WO06 | €384,000 | all              | €0               | ⚑ no                |
   | WO07 | €120,000 | all              | €0               | ⚑ no                |
   | WO08 | €418,000 | €127,156.81      | €290,843.19      | yes, 20 Oct         |
   | WO09 | €110,000 | €0               | €110,000         | yes, 27 Oct         |
   | WO11 | €75,000  | —                | ⚑ check          | yes, 27 Oct         |
   | WO12 | €75,000  | —                | ⚑ check          | yes, 27 Oct         |
   | WO13 | €75,000  | €0               | €75,000          | ⚑ no                |
   | WO14 | €40,000  | €0               | €40,000          | yes, 28 Oct         |
   | WO15 | $90,000  | $0               | $90,000          | ⚑ no                |
   | WO16 | €20,000  | €0               | €20,000          | ⚑ no (draft)        |
   | WO18 | €53,500  | €0               | €53,500          | ⚑ no (drafting)     |

   Cockpit hygiene before any figure goes to RC [LIVE]:
   - Re-plan WO13 and WO14 inside their WO terms.
   - Fix the RC Roles funding (EOS Core in the cockpit vs EOS Growth in WO08).
   - Fix the Aurora Deploy quarter.
   - Link a project to WO15; it exists in the cockpit with no project.

2. **Unsigned items with verbal RC agreement.**
   - Confirmed with RC on FY27: OpBI & Sustainability (WO22), Sphynx (WO21), Gateway (WO20), EOS Value Dashboard (WO19), Aurora (WO25).
   - Not confirmed: Programme Director (WO23) and SRM (WO24).
   - Under discussion, no WO: Classification (competitive), NSV and CORTEX; the cockpit has archived the last two.
   - The October action reads "Work Orders: Ash · Pierre" [OCT s7]. ⚑ No owner is named for each WO push.
3. **Transformational DDL envelope corrected?** No. No client price was ever set, and the cockpit has now archived the line.

**Scope** 4. **CORTEX.** There is no scope document, but a directional brief exists in the cortex repo. ⚑ Owner and date NOT ON RECORD. Proposal: Gianmarco turns that brief into a Phase 1 scope once RC names the PO. 5. **Gateway extension (WO20).** No scope document, and the WO20 file is not started. It is needed by mid-Nov to sign in December. ⚑ Date not agreed. 6. **Masterdata DDL.** Archived. No scope and no resource. Remove it.

**Quality** 7. **RFC / DARB / BIRB pass rate.** The September deck says "89%, 8 of 9 boards first time", but **no log stands behind it**. The Classification proposal says 95%. Pick one figure backed by a board log before 6 Nov. October boards: FEX Trusted model has conditional DAAC sign-off with one fix outstanding; CS Trusted model had its second review on 2 Nov (⚑ outcome not on record), then DAAC [OCT s12]. 8. **Quality concerns raised by RC.** Nothing formal; the "Voice from RC" slide is still awaiting Alexis and Ash. Known friction:

- Set2Sell has stalled FEX & CS.
- The Gateway Supply sign-off was missed because the key user was unavailable.
- EOS VD needs one owner for KPI definitions [OCT s10–12].

9. **VitalBI architects' session scheduled?** ⚑ Not on record. It is critical before Discovery on 16 Nov.

**Staffing** 10. **Open staffing gaps.** The OpBI pod has **no lead**. Transformational DDL has no candidate. The WO13 and WO14 squads are not named [OCT s13]. **Δ Cockpit capacity vs demand** (plain weekly average, including pipeline) [LIVE]:

    | Role | Gap (FTE) |
    |---|---|
    | Functional Analyst | Nov −3.9, Dec −6.0, Jan −3.5 |
    | Data Engineer | Nov −3.8, Dec −5.0, Jan −5.2, Feb −4.5 |
    | Delivery Lead | Dec −1.5 |
    | Web App | Jan −2.0, if Classification is won |
    | Architect | Dec–Jan −1.2 |
    | Data Viz | −0.5 to −1.2 |
    | Change Manager | surplus of +0.5 to +1.0 |

11. **NSV Sprint 1 resources.** Not confirmed. There is no WO, and NSV is archived in the cockpit.

**Renewal** 12. **RC Roles Q1.27 renewal.** It is now WO23 (PD only, €270K, owner Ash), **not confirmed**, plus WO22 (CM + SME inside OpBI & Sustainability, owner Johnny), **confirmed**. 13. **Foundry renewal.** CO01 is signed: Pierre Mc Gregor is SOW Owner and Matthew Hillegass signed. What remains is the December signing wave of about seven FY27 WOs.

---

## Sources

| Code               | Where (relative to `05_GitHub\`)                                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| SIG                | Signed DocuSign PDFs, `unified_foundry_contracts\msow-2712\{co01,wo08,wo09,wo11,wo12,wo14}-*\*.pdf` (untracked)                               |
| REG                | `unified_foundry_contracts\msow-2712\README.md`, the WO register (incl. uncommitted rows WO16–WO26, 3 Nov)                                    |
| WOxx               | `unified_foundry_contracts\msow-2712\woxx-*\woxx-*.md`. WO22 is on branch `claude/wo22-opbisustainability-efe189`. WO15 has uncommitted edits |
| LIVE               | Live cockpit (Neon), rev 647, 2 Nov 2026, read-only                                                                                           |
| PL29               | `unified_foundry_resource_management\data\pipeline-2026-09-29.md` (cockpit rev 299, stale)                                                    |
| OCT sN             | `unified_foundry_opsteerco\5. UF October 2026 - Op SteerCo.pptx`, slide N (30 Oct)                                                            |
| OCT content.py     | `unified_foundry_opsteerco\october-steerco\content.py`                                                                                        |
| SEP sN / SEP recap | `unified_foundry_opsteerco\4. UF September 2026 - Op SteerCo.pptx` / recap email html                                                         |
| PORT               | `unified_foundry_opsteerco\portfolio\portfolio.md` (draft v2, 27 Oct)                                                                         |
| FY27               | `unified_foundry_opsteerco\fy27-outlook\README.md` (30 Oct, cockpit rev 643)                                                                  |
| CIO                | `unified_foundry_opsteerco\cio-cfo-slide\VALUE_MODEL.md`                                                                                      |
| CTX                | `cortex\wiki\program\cortex-commercial-control-tower.md`                                                                                      |
| Q:x                | `unified_foundry_proposals\<x>\` quotation or brief                                                                                           |
| PROP               | `unified_foundry_proposals\README.md`                                                                                                         |
| T:x                | Past Claude sessions in `.claude\projects\…`: CFF portfolio (27 Oct), SUDP (27 Oct), CKP cockpit WO09 calc                                    |
| v0.3               | `unified_foundry_opsteerco\governance-log\RC_Delivery_Governance_v03.md`                                                                      |
