@main def main(cpgFile: String): Unit = {
  importCpg(cpgFile)
  cpg.literal.l.filter(_.code.nonEmpty).foreach { literal =>
    val file = literal.file.name.headOption.getOrElse("")
    val line = literal.lineNumber.map(_.toString).getOrElse("")
    val method = literal.method.name.headOption.getOrElse("")
    val code = literal.code.replace("\n", "\\n").replace("\t", "\\t")
    println("LIT\t" + file + "\t" + line + "\t" + method + "\t" + code)
  }
}
